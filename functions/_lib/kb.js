/**
 * Knowledge base: retrieval over the catalogue index + editorial FAQ entries.
 *
 * No Vectorize, no embeddings, no dependencies. With ~140 SKUs and a couple of
 * dozen FAQ entries, scored keyword matching is both fast enough and far more
 * predictable than a vector store — and it costs nothing.
 *
 * Design rules:
 *  - Retrieval never blocks a reply. If the index is unavailable, callers get
 *    an empty result set and the assistant says it does not know.
 *  - Nothing here invents facts. Facts come from data/kb.json (extracted from
 *    published site content) and data/kb-products.json (built from the
 *    catalogue). If a question has no supporting entry, we return nothing and
 *    the assistant routes the buyer to an RFQ.
 */

const TTL_MS = 10 * 60 * 1000;

let cache = null;
let cacheAt = 0;
let inflight = null;

/**
 * Function words that carry no retrieval signal but match almost any answer.
 * Without this filter "tell me about SL-B150" scores the company blurb highly
 * because it contains "for", "our", "and" — and the actual product loses.
 */
const STOP = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'can', 'could', 'would', 'should', 'shall', 'will',
  'may', 'might', 'must', 'i', 'me', 'my', 'we', 'our', 'us', 'you', 'your',
  'it', 'its', 'of', 'to', 'in', 'on', 'at', 'for', 'with', 'about', 'tell',
  'what', 'how', 'when', 'where', 'who', 'which', 'and', 'or', 'but', 'if',
  'have', 'has', 'had', 'there', 'here', 'this', 'that', 'these', 'those',
  'from', 'by', 'as', 'so', 'than', 'then', 'very', 'just', 'get', 'got',
  'any', 'some', 'much', 'many', 'more', 'most', 'other', 'into', 'over',
  'also', 'only', 'own', 'same', 'too', 'please', 'need', 'want', 'like',
  'know', 'thanks', 'hi', 'hello', 'hey', 'your', 'yours',
]);

/** English words, CJK bigrams, and the raw query for phrase-level matching. */
export function tokenize(q) {
  const s = String(q || '').toLowerCase().trim();
  if (!s) return [];

  const tokens = new Set();
  const raw = s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (raw) tokens.add(raw);

  for (const w of raw.split(/\s+/)) {
    const t = w.trim();
    if (t.length >= 2) tokens.add(t);
  }

  // CJK: split runs into bigrams so "户外防水" still matches "防水".
  const runs = s.match(/[\u4e00-\u9fff\u3400-\u4dbf]+/g) || [];
  for (const run of runs) {
    if (run.length >= 2) tokens.add(run);
    for (let i = 0; i + 2 <= run.length; i++) tokens.add(run.slice(i, i + 2));
  }

  // Model codes such as "sl-b150" or "slb150".
  // The middle [a-z]{0,2} matters: catalogue codes put a series letter before
  // the number (SL-B150 = Beam 150W). Without it the regex only captures
  // "b150" and the model never matches.
  for (const m of s.match(/[a-z]{1,4}[- ]?[a-z]{0,2}\d{2,5}[a-z]?/g) || []) {
    tokens.add(m.replace(/[^a-z0-9]/g, ''));
    tokens.add(m);
  }

  return [...tokens].filter((t) => t.length >= 2 && !STOP.has(t)).slice(0, 24);
}

async function fetchJson(request, file) {
  const url = new URL('/data/' + file, request.url);
  const res = await fetch(url.toString(), { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(file + ' -> HTTP ' + res.status);
  return res.json();
}

/**
 * Loads both indexes. Cached in the isolate for TTL_MS so a CMS edit to
 * kb.json goes live within ten minutes without a redeploy.
 */
export async function loadKb(request) {
  const now = Date.now();
  if (cache && now - cacheAt < TTL_MS) return cache;
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const [prod, faq] = await Promise.all([
        fetchJson(request, 'kb-products.json').catch(() => ({ items: [] })),
        fetchJson(request, 'kb.json').catch(() => ({ entries: [] })),
      ]);
      cache = {
        products: Array.isArray(prod.items) ? prod.items : [],
        entries: Array.isArray(faq.entries) ? faq.entries : [],
      };
      cacheAt = Date.now();
      return cache;
    } catch (e) {
      // Never throw: an unreadable KB degrades to "I don't know", not a 500.
      cache = { products: [], entries: [] };
      cacheAt = Date.now();
      return cache;
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

/**
 * Generic vs specific terms, measured against this catalogue rather than a
 * word list.
 *
 * A term that appears in more than a quarter of the products identifies
 * nothing on its own — dmx, led, light, moving, head all do, and scoring them
 * like they matter is what dragged every DMX-controlled effect machine into a
 * splitter article. A term that appears in a small slice identifies exactly one
 * family: splitter, truss, gobo, prism, zoom. Zoom is in ~13% of the catalogue
 * and is absolutely a useful discriminator; IDF alone said otherwise and cost us
 * the whole topic.
 *
 * @returns {{weights:Map<string,number>, generic:Set<string>}}
 */
/**
 * The forms of a term to look for. English plurals are the same term, and
 * treating them as different words is how "heads" came to look like a rare
 * discriminator: only a laser and an 8-head bar contain the literal string.
 */
function termForms(t) {
  const out = [t];
  if (t.length > 4 && /(?:ch|sh|s|x|z)es$/.test(t)) out.push(t.slice(0, -2));
  else if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss') && !t.endsWith('us')) out.push(t.slice(0, -1));
  return out;
}

function termStats(tokens, products) {
  const weights = new Map();
  const generic = new Set();
  const n = Math.max(1, products.length);
  for (const t of tokens) {
    if (!t || t.length < 2) {
      weights.set(t, 0.2);
      generic.add(t);
      continue;
    }
    const forms = termForms(String(t).toLowerCase());
    let df = 0;
    for (const p of products) {
      const hay = String(p.hay || '').toLowerCase();
      const model = String(p.model || '').toLowerCase();
      const name = String(p.name || '').toLowerCase();
      if (forms.some((f) => hay.includes(f) || model.includes(f) || name.includes(f))) df++;
    }
    // Ordering weight: rare terms rank higher, never lower than a third.
    weights.set(t, Math.max(0.33, Math.log(n / (1 + df)) / Math.log(n)));
    if (df / n > 0.25) generic.add(t);
  }
  return { weights, generic };
}

function scoreProduct(item, tokens, raw, stats) {
  const hay = item.hay || '';
  const model = String(item.model || '').toLowerCase();
  const name = String(item.name || '').toLowerCase();
  const weights = (stats && stats.weights) || null;
  const generic = (stats && stats.generic) || new Set();
  const weightOf = (t) => (weights && weights.has(t) ? weights.get(t) : 1);
  let score = 0;
  let specific = 0;

  if (raw) {
    if (model && model.replace(/[- ]/g, '') === raw.replace(/[- ]/g, '')) score += 120;
    else if (model && raw.includes(model)) score += 60;
    if (name.includes(raw)) score += 30;
  }
  for (const t of tokens) {
    const forms = termForms(String(t).toLowerCase());
    const flat = forms.map((f) => f.replace(/[- ]/g, ''));
    let hit = 0;
    if (model && flat.some((f) => model.replace(/[- ]/g, '').includes(f))) hit = 25;
    else if (forms.some((f) => name.includes(f))) hit = 12;
    else if (forms.some((f) => hay.includes(f))) hit = 6;
    if (!hit) continue;
    score += hit * weightOf(t);
    if (!generic.has(t)) specific = Math.max(specific, hit);
  }
  // Only terms that narrow the catalogue make a product a result. What survives
  // is then ordered by score, so the rarest match still wins.
  return { score, specific };
}

function scoreEntry(e, tokens, raw) {
  let score = 0;
  const q = String(e.q || '').toLowerCase();
  const a = String(e.a || '').toLowerCase();
  const tags = (Array.isArray(e.tags) ? e.tags : []).map((t) => String(t).toLowerCase());

  for (const t of tokens) {
    if (tags.some((x) => x === t)) score += 30;
    // Partial tag hits are weak: "ship" matches the "shipping" tag, which made
    // "how much to ship a container" answer with the lead-time entry. Worth
    // something, but not enough to pass the threshold on its own.
    else if (tags.some((x) => x.includes(t))) score += 8;
    else if (q.includes(t)) score += 12;
    else if (a.includes(t)) score += 3;
  }
  if (raw && q.includes(raw)) score += 20;
  return score;
}

/**
 * @returns {{products: Array, entries: Array, tokens: string[], ok: boolean}}
 *   ok=false means the KB was empty or unreachable — callers must not let the
 *   model answer factual questions in that state.
 */
export async function search(request, query, opts = {}) {
  const topK = opts.topK || 4;
  const kb = await loadKb(request);
  const raw = String(query || '').toLowerCase().trim();
  const tokens = tokenize(query);

  if (!kb.products.length && !kb.entries.length) {
    return { products: [], entries: [], tokens, ok: false, modelHit: false, topProductScore: 0 };
  }

  // Did the buyer name a specific model? If so the product answer must win,
  // otherwise a generic FAQ entry can outrank it on incidental wording.
  let modelHit = false;
  for (const p of kb.products) {
    const m = String(p.model || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (m.length < 5) continue;
    const hit = tokens.some((t) => {
      const n = String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
      return n === m || n.includes(m);
    });
    if (hit) {
      modelHit = true;
      break;
    }
  }

  // Minimum scores matter. An answer-body hit is only worth 4 points, so a
  // single incidental word ("fixture") was enough to surface a totally
  // unrelated entry. Requiring 12 means at least a question-text hit, a tag
  // hit, or three body hits — otherwise we admit we don't know, which is
  // always better than a confident wrong answer.
  const stats = termStats(tokens, kb.products);
  const prodScored = kb.products
    .map((p) => {
      const r = scoreProduct(p, tokens, raw, stats);
      return { p, s: r.score, specific: r.specific };
    })
    // A buyer naming a model must still get that model back, so an exact model
    // hit bypasses the generic-term bar.
    .filter((x) => (x.specific > 0 || modelHit) && x.s >= 8)
    .sort((a, b) => b.s - a.s);

  const prods = prodScored.slice(0, topK).map((x) => x.p);
  const topProductScore = prodScored.length ? prodScored[0].s : 0;

  const entries = kb.entries
    .map((e) => ({ e, s: scoreEntry(e, tokens, raw) }))
    .filter((x) => x.s >= 12)
    .sort((a, b) => b.s - a.s)
    .slice(0, 3)
    .map((x) => x.e);

  return { products: prods, entries, tokens, ok: true, modelHit, topProductScore };
}

/**
 * Image paths the response is allowed to reference.
 *
 * The allowlist is built from retrieved products only, never from the whole
 * catalogue: a post may illustrate itself with a fixture it actually cites.
 * Anything outside this list is dropped downstream, which is the only thing
 * standing between us and a 404 hero image on a published page.
 */
export function factImages(result) {
  const out = [];
  for (const p of (result && result.products) || []) {
    const im = String((p && p.image) || '').trim();
    if (im && out.indexOf(im) === -1) out.push(im);
  }
  return out;
}

/**
 * Compact, model-ready rendering of retrieved facts.
 *
 * `opts.images` adds an `Image:` line per product. It is opt-in because the
 * visitor-facing chat would otherwise see filesystem paths in its context and
 * occasionally quote one back to a buyer; only the content factory needs them.
 */
export function renderFacts(result, opts) {
  const withImages = !!(opts && opts.images);
  const lines = [];
  for (const e of result.entries) {
    lines.push(`Q: ${e.q}\nA: ${e.a}`);
  }
  // Content-factory only: the article prompt asks for one range-page link,
  // so the model must see the real URLs instead of assembling them from a
  // pattern. Chat (`sales.js`) does not pass `opts.ranges` and sees nothing.
  if (opts && opts.ranges && result.products.length) {
    const cats = [...new Set(result.products.map((p) => p.category).filter(Boolean))];
    const linesForCats = cats
      .filter((c) => opts.ranges[c])
      .map((c) => `${c}: ${opts.ranges[c]}`);
    if (linesForCats.length) {
      lines.push('RANGE PAGES (link the matching one once in the article):\n' + linesForCats.join('\n'));
    }
  }
  for (const p of result.products) {
    // The path is printed because the prompt asks for
    // "[model](/products/<category>/<id>) where category and id come from FACTS".
    // Without this line the model invents both, and a link to a category that
    // does not exist is exactly what it invented.
    lines.push(
      `PRODUCT ${p.model} — ${p.name}\n` +
        `URL: /products/${p.category}/${p.id}\n` +
        `Price: ${p.price != null ? 'USD ' + p.price : 'on request'}\n` +
        (withImages && p.image ? `Image: ${p.image}\n` : '') +
        `${p.shortDesc || ''}\n` +
        `Specs: ${p.specText || 'n/a'}`
    );
  }
  return lines.join('\n\n');
}
