/**
 * category-counts.js
 * Keeps category / subcategory model counts on landing pages in sync with
 * data/products.json (the single source of truth). Hard-coded numbers in the
 * HTML stay as a no-JS fallback and are replaced once data loads.
 *
 * Usage:
 *   Category total:  <span data-cc-cat="pixel">68 models</span>
 *   Subcategory:     <span data-cc-sub="pixel:pixel-matrix">45 models</span>
 *   Category cards:  <a data-cc-cat="pixel"> ... <span class="ent-card-count">68 models</span></a>
 *                    (the script finds the .ent-card-count / .catp-subs-n child
 *                     if the marker is on the parent card element)
 */
(function () {
  'use strict';

  var nodes = document.querySelectorAll('[data-cc-cat], [data-cc-sub]');
  if (!nodes.length) return;

  // Where products.json lives relative to these root-level landing pages.
  // Resolve from the current script URL so it works on any path.
  var DATA_URL = '/data/products.json';

  function write(el, value) {
    // Replace the first number in the text (count may be mid-sentence, e.g.
    // "A selection from the 68 models in this range"), keep the rest intact.
    var text = el.textContent || '';
    if (!/\d/.test(text)) return;
    el.textContent = text.replace(/\d+/, String(value));
  }

  function findTarget(el) {
    // If the marker sits on a card wrapper, drill into its count child.
    if (el.querySelector) {
      var child = el.querySelector('.ent-card-count, .catp-subs-n, .catp-subs-n');
      if (child) return child;
    }
    return el;
  }

  fetch(DATA_URL, { cache: 'no-cache' })
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (data) {
      var products = data.products || [];
      var cat = {};
      var sub = {};
      products.forEach(function (p) {
        var c = p.category;
        if (!c) return;
        cat[c] = (cat[c] || 0) + 1;
        var key = c + ':' + p.sub;
        if (p.sub) sub[key] = (sub[key] || 0) + 1;
      });

      Array.prototype.forEach.call(nodes, function (el) {
        var c = el.getAttribute('data-cc-cat');
        var s = el.getAttribute('data-cc-sub');
        var value = null;
        if (c) {
          value = cat[c];
        } else if (s) {
          value = sub[s];
        }
        if (value == null) return; // unknown key -> keep fallback
        write(findTarget(el), value);
      });
    })
    .catch(function () { /* keep the hard-coded fallback numbers */ });
})();
