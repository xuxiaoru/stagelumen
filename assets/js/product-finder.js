/**
 * RiGeBa Lighting — Product Finder (快速选型器)
 *
 * Three questions — application / effect / budget — mapped onto fields that
 * already exist on all 812 products in data/products.json:
 *   application -> p.applications (11 real tags, 812/812 populated)
 *   effect      -> p.category    (17 real categories)
 *   budget      -> p.price       (EXW USD per fixture, 812/812 populated)
 *
 * No backend, no new data. Matching runs in the browser from the same
 * products.json the catalogue uses. Results reuse the quote cart via
 * [data-quote-add], so a shortlist built here arrives in the RFQ basket.
 *
 * Public API: window.ProductFinder = { run, scenes, effects, budgets }
 */
(function () {
  'use strict';

  var SITE = 'https://www.rigebalighting.com/';

  // Application groups use only real tags from data.applications, plus a
  // category hint where the tag alone is too broad (Theatre / Club).
  var SCENES = [
    { id: 'concert', label: 'Concert & touring', apps: ['Touring', 'Stage'], cats: [] },
    { id: 'event', label: 'Event & wedding', apps: ['Event', 'Rental'], cats: [] },
    { id: 'theatre', label: 'Theatre & performance', apps: ['Stage'], cats: ['theatre', 'profile', 'follow-spot'] },
    { id: 'club', label: 'Club & DJ', apps: ['Event'], cats: ['dj-booth', 'effect', 'floor', 'laser'] },
    { id: 'outdoor', label: 'Architectural & outdoor', apps: ['Architectural', 'Facade & Building', 'Outdoor Event', 'Landscape', 'Wall Wash'], cats: [] }
  ];

  var EFFECTS = [
    { id: 'moving', label: 'Moving heads', cats: ['moving'] },
    { id: 'pixel', label: 'Pixel & effects', cats: ['pixel', 'effect'] },
    { id: 'par', label: 'LED PAR & uplights', cats: ['par'] },
    { id: 'profile', label: 'Profile & spots', cats: ['profile', 'theatre', 'follow-spot'] },
    { id: 'laser', label: 'Lasers', cats: ['laser'] },
    { id: 'floor', label: 'Dance floors', cats: ['floor'] },
    { id: 'gobo', label: 'Gobo & projectors', cats: ['gobo'] },
    { id: 'kinetic', label: 'Kinetic lifts', cats: ['kinetic'] },
    { id: 'control', label: 'Controllers & rigging', cats: ['controller', 'truss', 'truss-lift', 'hook-clamp'] }
  ];

  var BUDGETS = [
    { id: 'b1', label: 'Under $100', min: 0, max: 100 },
    { id: 'b2', label: '$100 – $300', min: 100, max: 300 },
    { id: 'b3', label: '$300 – $800', min: 300, max: 800 },
    { id: 'b4', label: '$800 – $2,000', min: 800, max: 2000 },
    { id: 'b5', label: '$2,000+', min: 2000, max: Infinity }
  ];

  var LIMIT = 4;
  var state = { scene: '', effect: '', budget: '' };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function appList(p) {
    var a = p.applications;
    if (Array.isArray(a)) return a.map(String);
    return a ? [String(a)] : [];
  }

  function hits(p, wanted) {
    var apps = appList(p), n = 0;
    for (var i = 0; i < wanted.length; i++) if (apps.indexOf(wanted[i]) !== -1) n++;
    return n;
  }

  function catalogue() {
    var api = window.StageLumenProducts;
    if (api && typeof api.load === 'function') return api.load();
    return fetch('data/products.json', { cache: 'no-cache' }).then(function (r) { return r.json(); });
  }

  function score(p, scene, effect, budget) {
    var s = 0;
    if (scene) {
      s += hits(p, scene.apps) * 3;
      if (scene.cats.indexOf(p.category) !== -1) s += 4;
    }
    if (effect && effect.cats.indexOf(p.category) !== -1) s += 5;
    if (budget && p.price >= budget.min && p.price < budget.max) {
      s += 3;
      var span = budget.max === Infinity ? budget.min * 2 : budget.max - budget.min;
      var mid = budget.min + span / 2;
      s += Math.max(0, 1 - Math.abs(p.price - mid) / (span || 1));
    }
    if ((p.badge || '').toLowerCase() === 'new') s += 1;
    s += Math.min(Number(p.rating) || 0, 5) * 0.3;
    return s;
  }

  function reason(p, scene, effect, budget) {
    var bits = [];
    if (scene && hits(p, scene.apps)) bits.push('used in ' + scene.label.toLowerCase());
    if (effect && effect.cats.indexOf(p.category) !== -1) bits.push(effect.label.toLowerCase());
    if (budget && p.price >= budget.min && p.price < budget.max) bits.push('in your budget');
    if (!bits.length) return 'A popular factory-direct model from our 812-product catalogue';
    return 'Matches ' + bits.join(' · ');
  }

  /** Filter in order; relax budget/effect/scene one at a time until LIMIT hits. */
  function match(data) {
    var scene = byId(SCENES, state.scene);
    var effect = byId(EFFECTS, state.effect);
    var budget = byId(BUDGETS, state.budget);
    var pool = data.products.filter(function (p) {
      return p && p.model && Number(p.price) > 0;
    });

    var combos = [
      { s: 1, e: 1, b: 1 },
      { s: 1, e: 1, b: 0 },
      { s: 1, e: 0, b: 1 },
      { s: 0, e: 1, b: 1 },
      { s: 1, e: 0, b: 0 },
      { s: 0, e: 0, b: 0 }
    ];

    for (var i = 0; i < combos.length; i++) {
      var c = combos[i];
      var useS = c.s ? scene : null;
      var useE = c.e ? effect : null;
      var useB = c.b ? budget : null;
      var list = pool.filter(function (p) {
        if (useS && !hits(p, useS.apps) && useS.cats.indexOf(p.category) === -1) return false;
        if (useE && useE.cats.indexOf(p.category) === -1) return false;
        if (useB && !(p.price >= useB.min && p.price < useB.max)) return false;
        return true;
      });
      if (list.length >= LIMIT) {
        return finish(list, useS, useE, useB, i > 0, data);
      }
    }
    return finish(pool, null, null, null, true, data);
  }

  function finish(list, scene, effect, budget, relaxed, data) {
    var cats = (data && data.categories) || {};
    var sorted = list.slice().sort(function (a, b) {
      return score(b, scene, effect, budget) - score(a, scene, effect, budget);
    });
    if (!scene && !effect && !budget) {
      var seen = {}, spread = [];
      for (var k = 0; k < sorted.length && spread.length < LIMIT; k++) {
        if (seen[sorted[k].category]) continue;
        seen[sorted[k].category] = 1;
        spread.push(sorted[k]);
      }
      sorted = spread;
    }
    list = sorted.slice(0, LIMIT);
    return list.map(function (p) {
      var label = cats[p.category] ? cats[p.category].label : p.category;
      var href = 'products/' + encodeURIComponent(p.category) + '/' + encodeURIComponent(p.id);
      return {
        model: p.model,
        name: p.name,
        price: p.price,
        image: p.image || (p.images && p.images[0]) || '',
        category: p.category,
        label: label,
        href: href,
        why: reason(p, scene, effect, budget)
      };
    });
  }

  function card(p) {
    var img = p.image
      ? '<img src="' + esc(p.image) + '" alt="' + esc(p.name) + '" loading="lazy" onerror="this.style.display=\'none\'" />'
      : '<span class="fr-ph">◉</span>';
    return '' +
      '<div class="fr-card">' +
        '<a class="fr-thumb" href="' + esc(p.href) + '">' + img + '</a>' +
        '<div class="fr-body">' +
          '<div class="fr-cat">' + esc(p.label) + '</div>' +
          '<a class="fr-name" href="' + esc(p.href) + '">' + esc(p.name) + '</a>' +
          '<div class="fr-price">EXW <strong>$' + Number(p.price).toLocaleString('en-US') + '</strong> / unit</div>' +
          '<div class="fr-why">' + esc(p.why) + '</div>' +
          '<div class="fr-actions">' +
            '<a class="fr-btn ghost" href="' + esc(p.href) + '">Details</a>' +
            '<span class="fr-btn primary" data-quote-add="' + esc(p.model) + '" title="Add to your quote list">＋ Quote</span>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function options(list, key, anyLabel) {
    return '<button type="button" class="fr-opt is-on" data-group="' + key + '" data-value="">' + esc(anyLabel) + '</button>' +
      list.map(function (o) {
        return '<button type="button" class="fr-opt" data-group="' + key + '" data-value="' + esc(o.id) + '">' + esc(o.label) + '</button>';
      }).join('');
  }

  function renderShell(root) {
    root.innerHTML = '' +
      '<div class="fr-grid">' +
        '<section class="fr-q"><h2>1. Where will it be used?</h2><p>Choose the closest application.</p><div class="fr-opts" id="frScenes">' +
          options(SCENES, 'scene', 'Any application') + '</div></section>' +
        '<section class="fr-q"><h2>2. What effect do you need?</h2><p>Pick a fixture type, or leave it open.</p><div class="fr-opts" id="frEffects">' +
          options(EFFECTS, 'effect', 'Any fixture type') + '</div></section>' +
        '<section class="fr-q"><h2>3. Budget per fixture?</h2><p>EXW USD, one unit. We confirm final pricing in the quote.</p><div class="fr-opts" id="frBudgets">' +
          options(BUDGETS, 'budget', 'Any budget') + '</div></section>' +
      '</div>' +
      '<div class="fr-go"><button type="button" class="fr-submit" id="frSubmit">Show my 4 matches →</button>' +
        '<span class="fr-go-note">812 models · factory-direct EXW · no email needed to see matches</span></div>' +
      '<div class="fr-out" id="frOut" aria-live="polite"></div>';

    root.querySelectorAll('.fr-opt').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var group = btn.getAttribute('data-group');
        var siblings = root.querySelectorAll('.fr-opt[data-group="' + group + '"]');
        for (var i = 0; i < siblings.length; i++) siblings[i].classList.remove('is-on');
        btn.classList.add('is-on');
        state[group] = btn.getAttribute('data-value');
      });
    });
    document.getElementById('frSubmit').addEventListener('click', function () { run(root); });
  }

  function addAll(models, btn) {
    var cart = window.SLQuoteCart;
    if (!cart || typeof cart.add !== 'function') return;
    btn.disabled = true;
    var original = btn.textContent;
    btn.textContent = 'Adding…';
    // add() re-reads localStorage each call — chain sequentially so none is lost.
    var chain = Promise.resolve();
    models.forEach(function (m) {
      chain = chain.then(function () { return cart.add(m, {}); });
    });
    chain.then(function () {
      btn.disabled = false;
      btn.textContent = original;
      cart.toast('Added ' + models.length + ' fixtures to your quote list', 'rfq.html', 'Continue to RFQ');
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = original;
      location.href = 'rfq.html';
    });
  }

  function run(root) {
    var out = document.getElementById('frOut');
    out.innerHTML = '<p class="fr-loading">Matching your brief against 812 real products…</p>';
    catalogue().then(function (data) {
      if (!data || !data.products) throw new Error('catalogue unavailable');
      var list = match(data);
      if (!list.length) {
        out.innerHTML = '<p class="fr-empty">No matches with those filters. <a href="products.html">Browse all 812 products →</a></p>';
        return;
      }
      out.innerHTML = '' +
        '<div class="fr-results-head"><h2>Your 4 matches</h2><p>Based on real factory data. Prices are EXW references — final quote confirms configuration, quantity and freight.</p></div>' +
        '<div class="fr-cards">' + list.map(card).join('') + '</div>' +
        '<div class="fr-foot">' +
          '<button type="button" class="fr-submit" id="frAddAll">Add all 4 to quote list →</button>' +
          '<a class="fr-link" href="rfq.html">Or describe your venue in the RFQ →</a>' +
        '</div>' +
        '<p class="fr-hint">Nothing is sent. Your shortlist is saved in this browser until you request a quote.</p>';
      document.getElementById('frAddAll').addEventListener('click', function () {
        addAll(list.map(function (p) { return p.model; }), this);
      });
      try { window.slTrack && window.slTrack('finder_run', [state.scene, state.effect, state.budget].join('/'), { results: list.length }); } catch (e) {}
    }).catch(function () {
      out.innerHTML = '<p class="fr-empty">Could not load the catalogue. <a href="products.html">Browse all products →</a></p>';
    });
  }

  function init() {
    var root = document.getElementById('finderApp');
    if (!root) return;
    renderShell(root);
  }

  window.ProductFinder = {
    run: run,
    scenes: SCENES,
    effects: EFFECTS,
    budgets: BUDGETS,
    match: match,
    setState: function (s) { state = Object.assign(state, s || {}); }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
