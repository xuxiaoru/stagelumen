/**
 * /api/live-chat — visitor side of the human-first live chat.
 *
 * GET  ?sessionId=cs_xxx&after=42  -> presence + new messages since rowid 42
 * POST {sessionId, message, attachments, sku, productName, ...} -> send a message
 *
 * Routing rule (agreed product behaviour): a human takes priority. When the
 * sales console has a live heartbeat, every visitor message goes straight into
 * the human queue and the visitor polls for the reply. When the console is
 * offline (or its heartbeat expired), the request is delegated to the existing
 * AI sales assistant so no buyer ever hits a dead end.
 *
 * Both modes share one transcript (chat_sessions / chat_messages) so a thread
 * started with AI can be read by a human and vice versa. Files are uploaded
 * separately through the public /api/upload (R2) endpoint; only descriptors
 * ({key,name,size,type}) travel through here and are stored in D1.
 */

import {
  ok, fail, handleOptions, readBody, str, clientIp, edgeCountry, uid,
} from '../_lib/util.js';
import {
  hitRate, hasDb, upsertChatSession, updateChatSession, insertChatMessage,
  attachChatMessageContext, getChatSession, listChatMessages, liveMessages, getPresence,
} from '../_lib/db.js';
import { ensureSchema } from '../_lib/schema.js';
import { maybeAlertChat } from '../_lib/chat-alert.js';
import { onRequest as chatOnRequest } from './chat.js';

const SESSION_RE = /^[a-z0-9_-]{8,48}$/i;
const MAX_ATT = 5;
const MAX_PRODUCTS = 8;
const MAX_BYTES = 10 * 1024 * 1024;
const IMG_PATH_RE = /^\/?assets\/images\/[A-Za-z0-9._\-\/]+$/;

function validSid(v) {
  const s = str(v, 48);
  return SESSION_RE.test(s) ? s : '';
}

/** Only accept R2 keys minted by /api/upload — never arbitrary bucket keys. */
function sanitizeAttachments(raw) {
  let arr = raw;
  if (typeof raw === 'string') {
    if (!raw) return [];
    try { arr = JSON.parse(raw); } catch (e) { return []; }
  }
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const a of arr.slice(0, MAX_ATT)) {
    if (!a || typeof a !== 'object') continue;
    const key = str(a.key, 300);
    if (!key || key.indexOf('uploads/') !== 0 || key.indexOf('..') !== -1) continue;
    out.push({
      key,
      name: str(a.name, 120) || 'file',
      size: Math.min(Math.max(parseInt(a.size, 10) || 0, 0), MAX_BYTES),
      type: str(a.type, 80),
    });
  }
  return out;
}

function sanitizeImage(v) {
  const p = str(v, 300);
  return IMG_PATH_RE.test(p) && p.indexOf('..') === -1 ? p : '';
}

/**
 * Models the buyer had selected when they sent this message. Kept per-message
 * so switching products mid-conversation does not rewrite earlier questions.
 * Accepts a JSON string or array, and falls back to the legacy single-SKU
 * fields so older callers keep working unchanged.
 */
function sanitizeProducts(raw, legacy = {}) {
  let arr = raw;
  if (typeof raw === 'string') {
    if (!raw) arr = null;
    else { try { arr = JSON.parse(raw); } catch (e) { arr = null; } }
  }
  if (!Array.isArray(arr) || !arr.length) {
    const sku = str(legacy.sku, 64);
    if (!sku) return [];
    arr = [{
      model: sku,
      name: str(legacy.productName, 200),
      image: str(legacy.productImage, 300),
      category: str(legacy.productCategory, 80),
    }];
  }
  const out = [];
  const seen = new Set();
  for (const p of arr.slice(0, MAX_PRODUCTS)) {
    if (!p || typeof p !== 'object') continue;
    const model = str(p.model, 64);
    if (!model || seen.has(model)) continue;
    seen.add(model);
    out.push({
      model,
      name: str(p.name, 200),
      image: sanitizeImage(p.image),
      category: str(p.category, 80),
    });
  }
  return out;
}

/** Fire-and-forget self-notification email; never delays the buyer's reply. */
function fireAlert(context, info) {
  const p = maybeAlertChat(context.env, info).catch((e) => {
    console.error('[chat.alert] ' + (e && e.message ? e.message : String(e)));
  });
  if (typeof context.waitUntil === 'function') context.waitUntil(p);
  return p;
}

async function snapshot(env, request, sessionId, afterSeq) {
  const presence = await getPresence(env);
  const session = sessionId ? await getChatSession(env, sessionId) : null;
  const messages = sessionId
    ? await liveMessages(env, sessionId, afterSeq || 0, 500)
    : [];
  return {
    online: presence.online,
    handledBy: presence.handledBy,
    mode: presence.online ? 'human' : 'ai',
    sessionId: sessionId || '',
    status: session ? (session.status || 'open') : '',
    messages,
  };
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return handleOptions();
  await ensureSchema(env);

  if (request.method === 'GET') return get_(context);
  if (request.method === 'POST') return post_(context);
  return fail('Method not allowed', 405);
}

async function get_(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const sid = validSid(url.searchParams.get('sessionId'));
  return ok(await snapshot(env, request, sid, url.searchParams.get('after')));
}

async function post_(context) {
  const { request, env } = context;
  if (request.method !== 'POST') return fail('Method not allowed', 405);

  const ip = clientIp(request);
  if (hasDb(env)) {
    const limited = await hitRate(env, 'live:' + ip, 30, 10).catch(() => false);
    if (limited) return fail('Too many messages. Please slow down.', 429);
  }

  let body;
  try {
    body = await readBody(request);
  } catch (e) {
    return fail('Invalid JSON body', 400);
  }

  const attachments = sanitizeAttachments(body.attachments);
  const message = str(body.message, 800);
  if (!message && !attachments.length) return fail('message or attachment is required', 422);
  // A screenshot with no typed caption still needs readable text in D1 and in
  // the AI prompt, so we label it with the attached file names.
  const content = message || ('[Attached: ' + attachments.map((a) => a.name).join(', ') + ']');

  const sessionId = validSid(body.sessionId) || uid('cs');
  const presence = await getPresence(env);
  const products = sanitizeProducts(body.products, body);
  const primary = products[0] || null;
  // Legacy single-SKU fields remain in the payload for the AI assistant and
  // for the session's "Viewing" summary in the agent console.
  const sku = primary ? primary.model : '';
  const productName = primary ? primary.name : '';
  const productImage = primary ? primary.image : '';

  if (presence.online) {
    // Human-first: persist the buyer's message + product context, flag the
    // thread as claimed so it stands out in the console, and let the console
    // poll pick it up.
    if (hasDb(env)) {
      await upsertChatSession(env, {
        id: sessionId,
        visitor: str(body.visitorId, 64) || sessionId,
        lang: str(body.lang, 8),
        page_url: str(body.pageUrl, 500),
        referrer: str(request.headers.get('referer'), 500),
        country: edgeCountry(request),
        ip,
        ua: str(request.headers.get('user-agent'), 300),
      });
      await updateChatSession(env, sessionId, {
        status: 'claimed',
        handled_by: presence.handledBy || 'live agent',
        ...(sku ? { model_hit: sku } : {}),
        ...(productName ? { product_name: productName } : {}),
        ...(productImage ? { product_image: productImage } : {}),
      });
      await insertChatMessage(env, {
        id: uid('cm'), session_id: sessionId, role: 'visitor',
        content, model: '', degraded: 0, sources: '',
        attachments, products,
      });
      const rows = await listChatMessages(env, sessionId, 300);
      await updateChatSession(env, sessionId, { msg_count: rows.length });
    }
    fireAlert(context, {
      sessionId, online: true, message: content, lang: str(body.lang, 8),
      country: edgeCountry(request), pageUrl: str(body.pageUrl, 500),
      products, attachments, sku,
    });
    return ok(await snapshot(env, request, sessionId, body.after));
  }

  // Offline fallback: delegate to the existing AI assistant. It reuses the
  // same session id, archives both turns, and qualifies hot leads as usual.
  const prior = (await listChatMessages(env, sessionId, 12))
    .filter((m) => m.role === 'visitor' || m.role === 'assistant' || m.role === 'human')
    .slice(-6)
    .map((m) => ({
      role: m.role === 'visitor' ? 'user' : 'assistant',
      content: str(m.content, 800),
    }));

  const chatRequest = new Request(new URL('/api/chat', request.url).toString(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      message: content,
      lang: str(body.lang, 8),
      sku,
      pageUrl: str(body.pageUrl, 500),
      visitorId: str(body.visitorId, 64),
      sessionId,
      history: prior,
    }),
  });

  const res = await chatOnRequest({
    request: chatRequest,
    env,
    waitUntil: context.waitUntil ? context.waitUntil.bind(context) : undefined,
  });
  if (!res.ok) return fail('Assistant unavailable', 503);

  if (attachments.length || products.length) {
    await attachChatMessageContext(env, sessionId, { attachments, products });
    if (sku || productName || productImage) {
      await updateChatSession(env, sessionId, {
        ...(sku ? { model_hit: sku } : {}),
        ...(productName ? { product_name: productName } : {}),
        ...(productImage ? { product_image: productImage } : {}),
      });
    }
  }

  fireAlert(context, {
    sessionId, online: false, message: content, lang: str(body.lang, 8),
    country: edgeCountry(request), pageUrl: str(body.pageUrl, 500),
    products, attachments, sku,
  });

  return ok(await snapshot(env, request, sessionId, body.after));
}
