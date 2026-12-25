/**
 * /api/live-chat — visitor side of the human-first live chat.
 *
 * GET  ?sessionId=cs_xxx&after=42  -> presence + new messages since rowid 42
 * POST {sessionId, message, ...}   -> send a message
 *
 * Routing rule (agreed product behaviour): a human takes priority. When the
 * sales console has a live heartbeat, every visitor message goes straight into
 * the human queue and the visitor polls for the reply. When the console is
 * offline (or its heartbeat expired), the request is delegated to the existing
 * AI sales assistant so no buyer ever hits a dead end.
 *
 * Both modes share one transcript (chat_sessions / chat_messages) so a thread
 * started with AI can be read by a human and vice versa.
 */

import {
  ok, fail, handleOptions, readBody, str, clientIp, edgeCountry, uid,
} from '../_lib/util.js';
import {
  hitRate, hasDb, upsertChatSession, updateChatSession, insertChatMessage,
  getChatSession, listChatMessages, liveMessages, getPresence,
} from '../_lib/db.js';
import { ensureSchema } from '../_lib/schema.js';
import { onRequest as chatOnRequest } from './chat.js';

const SESSION_RE = /^[a-z0-9_-]{8,48}$/i;

function validSid(v) {
  const s = str(v, 48);
  return SESSION_RE.test(s) ? s : '';
}

async function snapshot(env, request, sessionId, afterSeq) {
  const presence = await getPresence(env);
  const session = sessionId ? await getChatSession(env, sessionId) : null;
  const messages = sessionId
    ? await liveMessages(env, sessionId, afterSeq || 0, 300)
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

  const message = str(body.message, 800);
  if (!message) return fail('message is required', 422);

  const sessionId = validSid(body.sessionId) || uid('cs');
  const presence = await getPresence(env);

  if (presence.online) {
    // Human-first: persist the buyer's message, flag the thread as claimed so
    // it stands out in the console, and let the console poll pick it up.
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
      });
      await insertChatMessage(env, {
        id: uid('cm'), session_id: sessionId, role: 'visitor',
        content: message, model: '', degraded: 0, sources: '',
      });
      const rows = await listChatMessages(env, sessionId, 300);
      await updateChatSession(env, sessionId, { msg_count: rows.length });
    }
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
      message,
      lang: str(body.lang, 8),
      sku: str(body.sku, 64),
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

  return ok(await snapshot(env, request, sessionId, body.after));
}
