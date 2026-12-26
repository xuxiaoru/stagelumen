/**
 * Self-notification for new live-chat / AI-chat consultations.
 *
 *独立于 lead 资格判定：不管客服工作台在线还是离线，也不管对话是否凑够
 * 4 轮、是否留下邮箱，只要看到「首次咨询」或距上次提醒超过冷却时间，
 * 就给店主自己发一封提醒邮件。同一会话用 CAS 抢锁 + 冷却时间防止刷屏。
 */

import { hasDb, one, run } from './db.js';
import { sendEmailVerbose } from './notify.js';

/** Repeat alert for the same conversation at most once every 30 minutes. */
export const CHAT_ALERT_COOLDOWN_MS = 30 * 60 * 1000;

/**
 * Atomically claim the right to send an alert for `sessionId`.
 * Returns true only for the one caller that wins; concurrent requests from
 * two isolates or from /api/live-chat + /api/chat cannot double-notify.
 */
export async function claimChatAlert(env, sessionId, now = Date.now(), cooldownMs = CHAT_ALERT_COOLDOWN_MS) {
  if (!hasDb(env) || !sessionId) return false;
  const token = String(now) + ':' + Math.random().toString(36).slice(2, 10);
  const threshold = now - cooldownMs;
  const won = await run(
    env,
    "UPDATE chat_sessions SET alert_sent_at = ? WHERE id = ? " +
    "AND (alert_sent_at IS NULL OR alert_sent_at = '' OR CAST(alert_sent_at AS INTEGER) <= ?)",
    [token, sessionId, threshold]
  );
  if (!won) return false;
  const row = await one(env, 'SELECT alert_sent_at FROM chat_sessions WHERE id = ?', [sessionId]);
  return !!(row && row.alert_sent_at === token);
}

function short(s, n) {
  const t = String(s || '').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

/**
 * Notify the owner of a new / resumed chat consultation.
 * Should be called via context.waitUntil so the buyer never waits for Resend.
 * Never throws; returns the verbose email result for diagnostics.
 */
export async function maybeAlertChat(env, info = {}) {
  if (!env || !env.RESEND_API_KEY || !env.NOTIFY_EMAIL) {
    return { ok: false, reason: 'email alerts not configured' };
  }
  const sessionId = String(info.sessionId || '').slice(0, 48);
  const now = Date.now();
  const claimed = await claimChatAlert(env, sessionId, now, info.cooldownMs);
  if (!claimed) return { ok: false, reason: 'cooldown or already alerted' };

  const mode = info.online ? 'LIVE AGENT ONLINE' : 'AI ASSISTANT (agent offline)';
  const models = Array.isArray(info.products) && info.products.length
    ? info.products.map((p) => p.model).join(', ')
    : (info.sku || '-');
  const files = Array.isArray(info.attachments) && info.attachments.length
    ? info.attachments.map((f) => f.name || f.key).join(', ')
    : 'none';
  const consoleUrl = 'https://www.rigebalighting.com/admin/live-chat.html?session=' +
    encodeURIComponent(sessionId);

  const subject = '[Live chat] ' + (info.online ? 'New visitor message' : 'New AI chat inquiry') +
    ' — ' + short(info.message || 'no text', 50);

  const text = [
    'New consultation on RiGeBa Lighting website',
    'Mode: ' + mode,
    'Session: ' + sessionId,
    'Time:   ' + new Date(now).toISOString(),
    'Language: ' + (info.lang || '-') + ' | Country: ' + (info.country || '-'),
    'Page:   ' + (info.pageUrl || '-'),
    'Models: ' + models,
    'Files:  ' + files,
    '',
    'Visitor message:',
    short(info.message || '(attachment only)', 800),
    '',
    'Open the agent console to reply:',
    consoleUrl,
  ].join('\n');

  return sendEmailVerbose(env, subject, text);
}
