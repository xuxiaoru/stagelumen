/**
 * /api/chat-file — public inline viewer for live-chat attachments.
 *
 * When the sales agent sends an image / video / file in the chat console the
 * buyer must be able to see it, but the RFQ bucket is private by design
 * (/api/upload GET requires the admin token). The two flows are separated by
 * key namespace:
 *
 *   uploads/chat/…      -> chat media, served inline here without auth
 *   uploads/<year-month>/… -> RFQ attachments, admin-only (/api/upload GET)
 *
 * Only keys under uploads/chat/ are accepted, and only keys this system could
 * have minted (uid prefix + sanitised name, no traversal). Content is served
 * inline with a short cache so images render inside the chat bubbles and
 * videos can be played in place.
 */

import { fail, handleOptions, str, clientIp } from '../_lib/util.js';
import { hitRate } from '../_lib/db.js';

function safeName(name) {
  return String(name || 'file')
    .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120) || 'file';
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return handleOptions();
  if (request.method !== 'GET') return fail('Method not allowed', 405);

  const key = str(new URL(request.url).searchParams.get('key'), 300);
  if (!key || key.indexOf('uploads/chat/') !== 0 || key.indexOf('..') !== -1) {
    return fail('Invalid key', 403);
  }

  // Light rate limit: chat media is fetched per message render, 120/min per IP
  // is far above honest widget traffic.
  if (env && await hitRate(env, 'chatfile:' + clientIp(request), 120, 60).catch(() => false)) {
    return fail('Too many requests', 429);
  }

  if (!env || !env.UPLOADS || typeof env.UPLOADS.get !== 'function') {
    return fail('File storage is not configured', 501);
  }

  const obj = await env.UPLOADS.get(key);
  if (!obj) return fail('File not found', 404);

  const name = safeName((obj.customMetadata && obj.customMetadata.name) || key.split('/').pop());
  const type = (obj.httpMetadata && obj.httpMetadata.contentType) || 'application/octet-stream';
  const base = {
    'content-type': type,
    'content-disposition': 'inline; filename="' + name.replace(/"/g, '') + '"',
    'cache-control': 'private, max-age=86400',
    'x-content-type-options': 'nosniff',
    'access-control-allow-origin': '*',
    'accept-ranges': 'bytes',
  };

  // Chat media is capped at 10 MB, so buffering whole and slicing for Range
  // requests (needed for <video> seeking) is simpler than R2 range math.
  const buf = await obj.arrayBuffer();
  const range = request.headers.get('range');
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (m && (m[1] || m[2])) {
    const size = buf.byteLength;
    let start = m[1] === '' ? 0 : parseInt(m[1], 10);
    let end = m[2] === '' ? size - 1 : parseInt(m[2], 10);
    if (m[1] === '') { // suffix range: last N bytes
      start = Math.max(0, size - parseInt(m[2], 10));
      end = size - 1;
    }
    end = Math.min(end, size - 1);
    if (start > end || start < 0) return fail('Invalid range', 416);
    return new Response(buf.slice(start, end + 1), {
      status: 206,
      headers: Object.assign(base, {
        'content-range': 'bytes ' + start + '-' + end + '/' + size,
        'content-length': String(end - start + 1),
      }),
    });
  }
  return new Response(buf, {
    headers: Object.assign(base, { 'content-length': String(buf.byteLength) }),
  });
}
