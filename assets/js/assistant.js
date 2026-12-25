/**
 * RiGeBa Lighting live chat + sales assistant widget.
 *
 * Human-first: on opening, the widget asks /api/live-chat whether a sales
 * agent has an active heartbeat in the console.
 *   - Online  -> messages go to the human queue and the widget polls for the
 *                agent's reply every 3 seconds (Cloudflare Pages has no
 *                WebSocket, so short polling is the reliable equivalent).
 *   - Offline -> messages are delegated to /api/chat, the existing AI sales
 *                assistant, with the same session id and transcript.
 *
 * Self-contained on purpose: owns its own <style> so it never depends on the
 * site stylesheet or its cache-busting version.
 */
(function () {
  'use strict';

  var LIVE_ENDPOINT = '/api/live-chat';
  var AI_ENDPOINT = '/api/chat';
  var SALES_EMAIL = 'sales20@rigelighting.com';
  var SESSION_KEY = 'sl_chat_session';
  var SESSION_MAX_MS = 24 * 60 * 60 * 1000;
  var POLL_MS = 3000;

  var QUICK = [
    'What is your MOQ?',
    'What is the lead time?',
    'Which certifications do you have?',
    'Do you support OEM?'
  ];

  var open = false;
  var busy = false;
  var online = false;
  var handledBy = '';
  var history = [];
  var sessionId = '';
  var lastSeq = 0;
  var rendered = {};
  var pollTimer = null;
  var unread = 0;
  var els = {};

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /** Stable per-visitor id, rotated daily so it is not a long-term cookie. */
  function getSessionId() {
    try {
      var raw = localStorage.getItem(SESSION_KEY);
      if (raw) {
        var parts = raw.split('|');
        var age = Date.now() - parseInt(parts[1], 10);
        if (parts[0] && isFinite(age) && age > 0 && age < SESSION_MAX_MS) {
          sessionId = parts[0];
          return sessionId;
        }
      }
    } catch (e) { /* private mode — fall through to a fresh id */ }

    sessionId = genId();
    saveSessionId();
    return sessionId;
  }

  function saveSessionId() {
    try { localStorage.setItem(SESSION_KEY, sessionId + '|' + Date.now()); }
    catch (e) { /* nothing else to do */ }
  }

  function genId() {
    var s = 'cs' + Date.now().toString(36);
    for (var i = 0; i < 4; i++) s += Math.random().toString(36).charAt(2);
    return s;
  }

  function css() {
    var s = document.createElement('style');
    s.textContent = [
      '.sl-asst{position:fixed;right:18px;bottom:18px;z-index:9998;font-family:inherit}',
      '.sl-asst-btn{position:relative;width:54px;height:54px;border-radius:50%;border:0;cursor:pointer;',
      'background:#ff6b00;color:#fff;font-size:22px;line-height:54px;text-align:center;',
      'box-shadow:0 4px 16px rgba(0,0,0,.22);padding:0}',
      '.sl-asst-btn:hover{background:#e85f00}',
      '.sl-asst-dot{position:absolute;top:-1px;right:-1px;width:14px;height:14px;border-radius:50%;',
      'background:#e5484d;border:2px solid #fff;font-size:0;display:none}',
      '.sl-asst-dot.on{display:block}',
      '.sl-asst-panel{display:none;position:fixed;right:18px;bottom:82px;width:340px;max-width:calc(100vw - 36px);',
      'height:440px;max-height:calc(100vh - 120px);background:#fff;border:1px solid #e3e3e3;',
      'border-radius:12px;box-shadow:0 10px 34px rgba(0,0,0,.18);flex-direction:column;overflow:hidden}',
      '.sl-asst-panel.on{display:flex}',
      '.sl-asst-head{background:#0d1117;color:#fff;padding:12px 14px;font-size:14px;font-weight:600;',
      'display:flex;justify-content:space-between;align-items:center}',
      '.sl-asst-head span{font-size:11px;opacity:.8;font-weight:400;display:block}',
      '.sl-asst-status{display:inline-flex;align-items:center;gap:6px}',
      '.sl-asst-led{width:7px;height:7px;border-radius:50%;background:#9aa4b2;display:inline-block;flex:none}',
      '.sl-asst-led.live{background:#22c55e;box-shadow:0 0 0 3px rgba(34,197,94,.22)}',
      '.sl-asst-close{background:none;border:0;color:#fff;font-size:20px;cursor:pointer;line-height:1;padding:0 4px}',
      '.sl-asst-body{flex:1;overflow-y:auto;padding:12px;background:#fafafa;font-size:13px;line-height:1.55}',
      '.sl-msg{margin-bottom:10px;max-width:88%;padding:8px 11px;border-radius:10px;white-space:pre-wrap;word-break:break-word}',
      '.sl-msg.me{background:#ff6b00;color:#fff;margin-left:auto;border-bottom-right-radius:3px}',
      '.sl-msg.bot{background:#fff;border:1px solid #e6e6e6;color:#222;border-bottom-left-radius:3px}',
      '.sl-msg.human{background:#eef9f0;border:1px solid #bfe6c8;color:#123;border-bottom-left-radius:3px}',
      '.sl-msg .sl-who{display:block;font-size:10px;text-transform:uppercase;letter-spacing:.4px;opacity:.65;margin-bottom:3px}',
      '.sl-note{font-size:11px;color:#888;text-align:center;margin:4px 0 10px}',
      '.sl-quick{padding:8px 12px 0;display:flex;flex-wrap:wrap;gap:6px}',
      '.sl-chip{border:1px solid #ff6b00;color:#ff6b00;background:#fff;border-radius:14px;',
      'padding:5px 10px;font-size:12px;cursor:pointer}',
      '.sl-chip:hover{background:#fff3e8}',
      '.sl-asst-foot{border-top:1px solid #ececec;padding:8px;display:flex;gap:6px;background:#fff}',
      '.sl-asst-foot input{flex:1;border:1px solid #ddd;border-radius:8px;padding:8px 10px;font-size:13px;outline:none}',
      '.sl-asst-foot input:focus{border-color:#ff6b00}',
      '.sl-send{background:#ff6b00;border:0;color:#fff;border-radius:8px;padding:0 14px;cursor:pointer;font-size:13px}',
      '.sl-send:disabled{opacity:.5;cursor:default}',
      '.sl-src{font-size:11px;color:#888;margin-top:4px}'
    ].join('');
    document.head.appendChild(s);
  }

  function currentSku() {
    var m = location.search.match(/[?&](?:sku|id|model)=([^&]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function push(who, text, meta) {
    var n = el('div', 'sl-msg ' + (who === 'me' ? 'me' : who === 'human' ? 'human' : 'bot'));
    if (meta && who === 'human') n.appendChild(el('span', 'sl-who', meta));
    n.appendChild(document.createTextNode(text));
    els.body.appendChild(n);
    els.body.scrollTop = els.body.scrollHeight;
    return n;
  }

  function note(text) {
    var n = el('div', 'sl-note', text);
    els.body.appendChild(n);
    els.body.scrollTop = els.body.scrollHeight;
    return n;
  }

  function setBusy(v) {
    busy = v;
    els.send.disabled = v;
    els.input.disabled = v;
    els.send.textContent = v ? '…' : 'Send';
  }

  function setStatus(isOnline, who) {
    var changed = isOnline !== online;
    online = !!isOnline;
    handledBy = who || '';
    els.led.className = 'sl-asst-led' + (online ? ' live' : '');
    els.statusText.textContent = online
      ? 'Live · ' + (handledBy || 'our sales team') + ' is online'
      : 'Offline · AI assistant · 24h email reply';
    els.input.placeholder = online
      ? 'Chat with our sales team…'
      : 'Ask about MOQ, lead time, specs…';
    if (changed && els.body.childNodes.length) {
      note(online
        ? 'Our sales team is now online — your messages go straight to them.'
        : 'Our sales team is offline for now. The AI assistant will help, or email ' + SALES_EMAIL + '.');
      if (online) startPolling();
    }
  }

  function renderIncoming(messages) {
    if (!messages || !messages.length) return;
    var gotHuman = false;
    for (var i = 0; i < messages.length; i++) {
      var m = messages[i];
      var seq = Number(m.seq || 0);
      if (seq > lastSeq) lastSeq = seq;
      if (!seq || rendered[seq]) continue;
      if (m.role === 'visitor') { rendered[seq] = true; continue; }
      rendered[seq] = true;
      if (m.role === 'human') {
        gotHuman = true;
        push('human', m.content || '', (handledBy || 'Sales') + ' · Live');
        history.push({ role: 'assistant', content: m.content || '' });
      } else if (m.role === 'assistant') {
        push('bot', m.content || '');
        if (m.degraded) els.body.lastChild.appendChild(el('div', 'sl-src', 'Answered from knowledge base'));
        history.push({ role: 'assistant', content: m.content || '' });
      }
    }
    if (gotHuman && !open) {
      unread++;
      els.badge.className = 'sl-asst-dot on';
      originalTitle = originalTitle || document.title;
      document.title = '● New chat reply — ' + originalTitle;
    }
  }

  var originalTitle = '';

  function poll() {
    if (!sessionId) return;
    fetch(LIVE_ENDPOINT + '?sessionId=' + encodeURIComponent(sessionId) + '&after=' + lastSeq, {
      headers: { 'accept': 'application/json' }
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return;
        setStatus(d.online, d.handledBy);
        renderIncoming(d.messages);
        if (!d.online) stopPolling();
      })
      .catch(function () { /* transient network error: next tick retries */ });
  }

  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(poll, POLL_MS);
  }

  function stopPolling() {
    if (!pollTimer) return;
    clearInterval(pollTimer);
    pollTimer = null;
  }

  function refreshPresence() {
    return fetch(LIVE_ENDPOINT + '?sessionId=' + encodeURIComponent(getSessionId()), {
      headers: { 'accept': 'application/json' }
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return;
        setStatus(d.online, d.handledBy);
        if (d.messages) renderIncoming(d.messages);
        if (d.online) startPolling(); else stopPolling();
      })
      .catch(function () { /* keep last known status */ });
  }

  function ask(text) {
    text = String(text || '').trim();
    if (!text || busy) return;

    push('me', text);
    history.push({ role: 'user', content: text });
    els.input.value = '';
    setBusy(true);

    var live = online;
    var wait = push('bot', live ? 'Sending…' : '…');

    var payload = live
      ? {
          sessionId: getSessionId(), message: text, lang: 'en',
          sku: currentSku(), pageUrl: location.href,
          visitorId: sessionId, after: lastSeq
        }
      : {
          message: text, sku: currentSku(), pageUrl: location.href,
          sessionId: getSessionId(), history: history.slice(-7)
        };

    fetch(live ? LIVE_ENDPOINT : AI_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        if (d && d.sessionId) { sessionId = d.sessionId; saveSessionId(); }
        if (d && d.online !== undefined) setStatus(d.online, d.handledBy);

        var before = Object.keys(rendered).length;
        if (d && d.messages) renderIncoming(d.messages);
        var gotRealReply = Object.keys(rendered).length > before;

        if (gotRealReply) {
          wait.parentNode.removeChild(wait);
        } else if (live) {
          wait.textContent = 'Sent — our sales team will reply here shortly.';
        } else if (d && d.reply) {
          wait.textContent = d.reply;
          history.push({ role: 'assistant', content: d.reply });
        } else {
          wait.textContent = "Sorry, I couldn't answer that.";
        }

        if (d && d.degraded && wait.parentNode) {
          wait.appendChild(el('div', 'sl-src', 'Answered from knowledge base'));
        }
        if (d && d.online) startPolling();
        els.body.scrollTop = els.body.scrollHeight;
      })
      .catch(function () {
        wait.textContent =
          "I can't reach the chat right now. Please email " +
          SALES_EMAIL +
          ' and a sales engineer will reply within 24 hours.';
      })
      .then(function () {
        setBusy(false);
        els.input.focus();
      });
  }

  function build() {
    css();
    getSessionId();

    var root = el('div', 'sl-asst');
    var panel = el('div', 'sl-asst-panel');
    var head = el('div', 'sl-asst-head');

    var title = el('div');
    title.appendChild(document.createTextNode('RiGeBa Lighting'));
    var statusLine = el('span', 'sl-asst-status');
    var led = el('i', 'sl-asst-led');
    var statusText = el('span', null, 'Checking availability…');
    statusLine.appendChild(led);
    statusLine.appendChild(statusText);
    title.appendChild(statusLine);

    var close = el('button', 'sl-asst-close', '×');
    close.setAttribute('aria-label', 'Close');
    close.onclick = toggle;

    head.appendChild(title);
    head.appendChild(close);

    var body = el('div', 'sl-asst-body');
    var quick = el('div', 'sl-quick');
    var foot = el('div', 'sl-asst-foot');
    var input = el('input');
    input.type = 'text';
    input.placeholder = 'Ask about MOQ, lead time, specs…';
    input.setAttribute('aria-label', 'Your question');
    var send = el('button', 'sl-send', 'Send');

    foot.appendChild(input);
    foot.appendChild(send);

    panel.appendChild(head);
    panel.appendChild(body);
    panel.appendChild(quick);
    panel.appendChild(foot);

    var btn = el('button', 'sl-asst-btn', '💬');
    btn.setAttribute('aria-label', 'Chat with sales');
    btn.onclick = toggle;
    var badge = el('span', 'sl-asst-dot', 'New message');
    btn.appendChild(badge);

    root.appendChild(panel);
    root.appendChild(btn);
    document.body.appendChild(root);

    els = {
      panel: panel, body: body, input: input, send: send, btn: btn,
      led: led, statusText: statusText, badge: badge
    };

    QUICK.forEach(function (q) {
      var c = el('button', 'sl-chip', q);
      c.onclick = function () { ask(q); };
      quick.appendChild(c);
    });

    send.onclick = function () { ask(input.value); };
    input.onkeydown = function (e) {
      if (e.key === 'Enter') { e.preventDefault(); ask(input.value); }
    };

    push('bot', 'Welcome to RiGeBa Lighting. Ask about products, MOQ, lead time or certifications.');
    refreshPresence();
  }

  function toggle() {
    open = !open;
    els.panel.classList.toggle('on', open);
    els.btn.textContent = open ? '×' : '💬';
    els.btn.appendChild(els.badge);
    if (open) {
      unread = 0;
      els.badge.className = 'sl-asst-dot';
      if (originalTitle) { document.title = originalTitle; originalTitle = ''; }
      refreshPresence();
      setTimeout(function () { els.input.focus(); }, 60);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build);
  } else {
    build();
  }
})();
