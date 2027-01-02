/**
 * /api/admin-live-chat — agent console for human-first live chat.
 *
 * GET    ?sessionId=cs_xxx&after=42  -> presence + one thread (+ new messages)
 * GET    (no sessionId)              -> presence + active conversation queue
 * POST   {action:'heartbeat', online:true, handledBy:'Vivian'}
 * POST   {action:'heartbeat', online:false, manual:true}   (agent clicked Offline)
 * POST   {action:'reply', sessionId, message, attachments?, products?, handledBy}
 *        (send to visitor; attachments must be uploads/chat/… R2 keys minted by
 *         /api/upload?scope=chat so /api/chat-file can serve them to the buyer)
 * POST   {action:'close', sessionId}                       (mark thread closed)
 *
 * Auth: Authorization: Bearer <ADMIN_TOKEN>  (or ?token=… for the browser).
 */

import {
  ok, fail, handleOptions, readBody, str, adminAuthorized, uid, nowIso,
} from '../_lib/util.js';
import {
  hasDb, getPresence, setPresence, getChatSession, listChatSessions,
  insertChatMessage, updateChatSession, liveMessages, listChatMessages,
  recallChatMessage, scalar,
} from '../_lib/db.js';
import { ensureSchema } from '../_lib/schema.js';

const MAX_ATT = 5;
const MAX_PRODUCTS = 8;
const MAX_BYTES = 10 * 1024 * 1024;
const IMG_PATH_RE = /^\/?assets\/images\/[A-Za-z0-9._\-\/]+$/;

/** Agent-sent files must live under uploads/chat/… so /api/chat-file can serve
 *  them to the buyer. RFQ attachments (uploads/<ym>/…) stay admin-only. */
function sanitizeAgentAttachments(raw) {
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
    if (!key || key.indexOf('uploads/chat/') !== 0 || key.indexOf('..') !== -1) continue;
    out.push({
      key,
      name: str(a.name, 120) || 'file',
      size: Math.min(Math.max(parseInt(a.size, 10) || 0, 0), MAX_BYTES),
      type: str(a.type, 80),
      // Poster frame minted client-side by the console for video attachments,
      // so the buyer's widget shows a thumbnail instead of a black box.
      poster: a.poster && String(a.poster).indexOf('uploads/chat/') === 0 &&
        String(a.poster).indexOf('..') === -1 ? str(a.poster, 300) : '',
    });
  }
  return out;
}

/** Product cards the agent picks in the console. `url` carries the pretty
 *  product path resolved client-side from the catalog. */
function sanitizeAgentProducts(raw) {
  let arr = raw;
  if (typeof raw === 'string') {
    if (!raw) return [];
    try { arr = JSON.parse(raw); } catch (e) { return []; }
  }
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (const p of arr.slice(0, MAX_PRODUCTS)) {
    if (!p || typeof p !== 'object') continue;
    const model = str(p.model, 64);
    if (!model || seen.has(model)) continue;
    seen.add(model);
    const image = str(p.image, 300);
    out.push({
      model,
      name: str(p.name, 200),
      image: IMG_PATH_RE.test(image) && image.indexOf('..') === -1 ? image : '',
      category: str(p.category, 80),
      url: str(p.url, 300),
    });
  }
  return out;
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return handleOptions();
  if (!adminAuthorized(request, env)) {
    return fail(env.ADMIN_TOKEN ? 'Unauthorized' : 'ADMIN_TOKEN is not configured', 401);
  }
  await ensureSchema(env);

  if (request.method === 'GET') return get_(context);
  if (request.method === 'POST') return post_(context);
  return fail('Method not allowed', 405);
}

async function get_(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const presence = await getPresence(env);
  const sid = str(url.searchParams.get('sessionId'), 48);
  const after = url.searchParams.get('after');

  if (sid) {
    const session = await getChatSession(env, sid);
    if (!session) return fail('Conversation not found', 404);
    const messages = await liveMessages(env, sid, after || 0, 500);
    return ok({ presence, session, messages });
  }

  const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '50', 10) || 50, 1), 100);
  const sessions = await listChatSessions(env, { status: 'all', limit });
  const last24 = new Date(Date.now() - 86400000).toISOString().replace('T', ' ').slice(0, 19);
  const active24 = await scalar(
    env,
    'SELECT COUNT(*) AS c FROM chat_sessions WHERE updated_at >= ?',
    [last24]
  );
  return ok({ presence, sessions, counts: { active24, total: sessions.length } });
}

async function post_(context) {
  const { request, env } = context;
  let body;
  try {
    body = await readBody(request);
  } catch (e) {
    return fail('Invalid JSON body', 400);
  }

  const action = str(body.action, 24).toLowerCase();

  if (action === 'heartbeat') {
    const online = body.online === true || body.online === 1 || body.online === 'true';
    // Any online=true (Go Online click or heartbeat) proves the agent is
    // present and always clears a previous manual-offline lock. Only an
    // explicit offline + manual=true sets that lock; a bare offline beacon
    // (tab unload) preserves it so a page refresh can reconnect cleanly.
    const manualOffline = online
      ? 0
      : (body.manual === true || body.manual === 1 || body.manual === 'true' ? 1 : null);
    const handledBy = str(body.handledBy, 80) || 'RiGeBa sales';
    const written = await setPresence(env, { online, handledBy, manualOffline });
    if (!written) return fail('Presence update failed', 500);
    return ok({ presence: await getPresence(env) });
  }

  if (action === 'reply') {
    const sid = str(body.sessionId, 48);
    const message = str(body.message, 2000);
    const attachments = sanitizeAgentAttachments(body.attachments);
    const products = sanitizeAgentProducts(body.products);
    if (!sid || (!message && !attachments.length && !products.length)) {
      return fail('sessionId and (message, attachments or products) are required', 422);
    }
    const session = await getChatSession(env, sid);
    if (!session) return fail('Conversation not found', 404);

    const handledBy = str(body.handledBy, 80) || 'RiGeBa sales';
    // A media/product-only reply still needs readable transcript text for D1,
    // the AI hand-off and email alerts.
    const parts = [];
    if (message) parts.push(message);
    if (products.length) {
      parts.push('[Product: ' + products.map((p) => p.model).join(', ') + ']');
    }
    if (attachments.length) {
      parts.push('[Attached: ' + attachments.map((a) => a.name).join(', ') + ']');
    }
    const written = await insertChatMessage(env, {
      id: uid('cm'), session_id: sid, role: 'human',
      content: parts.join('\n'), model: '', degraded: 0, sources: '',
      attachments, products,
    });
    if (!written) return fail('Could not save reply', 500);
    const rows = await listChatMessages(env, sid, 300);
    await updateChatSession(env, sid, {
      status: 'claimed', handled_by: handledBy, msg_count: rows.length,
    });
    return ok({
      message: { role: 'human', content: parts.join('\n'), attachments, products, created_at: nowIso() },
      session: await getChatSession(env, sid),
    });
  }

  if (action === 'close') {
    const sid = str(body.sessionId, 48);
    if (!sid) return fail('sessionId is required', 422);
    const written = await updateChatSession(env, sid, { status: 'closed' });
    if (!written) return fail('Update failed', 500);
    return ok({ session: await getChatSession(env, sid) });
  }

  if (action === 'recall') {
    const sid = str(body.sessionId, 48);
    const messageId = str(body.messageId, 48);
    if (!sid || !messageId) return fail('sessionId and messageId are required', 422);
    const session = await getChatSession(env, sid);
    if (!session) return fail('Conversation not found', 404);
    const written = await recallChatMessage(env, sid, messageId);
    if (!written) return fail('Message not found, already recalled, or not recallable', 404);
    return ok({ recalled: true, session: await getChatSession(env, sid) });
  }

  return fail('Unknown action: ' + (action || '(empty)'), 422);
}
