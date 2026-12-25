/**
 * RiGeBa Lighting live chat + sales assistant widget (v14).
 *
 * Human-first: on opening, the widget asks /api/live-chat whether a sales
 * agent has an active heartbeat in the console.
 *   - Online  -> messages go to the human queue and the widget polls for the
 *                agent's reply every 3 seconds (Cloudflare Pages has no
 *                WebSocket, so short polling is the reliable equivalent).
 *   - Offline -> the same endpoint delegates to /api/chat, the existing AI
 *                sales assistant, and returns the full transcript.
 *
 * Both modes share one transcript: messages are always rendered from the
 * server's rowid sequence so a reload never loses the visitor's own lines
 * and nothing is duplicated.
 *
 * Entry points (all wired automatically by this file, on every page that
 * loads it):
 *   1. Floating launcher + "Chat with us" label, bottom right
 *   2. Top bar "Live Chat" item
 *   3. Header "Live Chat" button next to "Get a Quote" (desktop)
 *   4. Sticky mobile action bar: Chat / WhatsApp / Quote (<= 768px)
 *   5. Any element with [data-chat-open], optionally with data-chat-prefill
 *      and data-chat-sku (used by product pages, RFQ, contact, finder)
 *   6. Public API: window.RiGeBaChat.open(prefill)
 */
(function () {
  'use strict';

  var LIVE_ENDPOINT = '/api/live-chat';
  var SALES_EMAIL = 'sales20@rigelighting.com';
  var DEFAULT_WA = 'https://wa.me/8613430262182';
  var SESSION_KEY = 'sl_chat_session';
  var EXPAND_KEY = 'sl_chat_expanded';
  var SESSION_MAX_MS = 24 * 60 * 60 * 1000;
  var POLL_MS = 3000;

  var LANG = (document.documentElement.lang || 'en').slice(0, 2).toLowerCase();
  var T = ({
    en: {
      chat: 'Live Chat', label: 'Chat with us', quote: 'Get a Quote',
      whatsapp: 'WhatsApp', head: 'RiGeBa Lighting',
      live: 'Live · {who} is online', offline: 'Offline · AI assistant · 24h email reply',
      onlinePlaceholder: 'Chat with our sales team…',
      offlinePlaceholder: 'Ask about MOQ, lead time, specs…',
      nowOnline: 'Our sales team is now online — your messages go straight to them.',
      nowOffline: 'Our sales team is offline for now. The AI assistant will help, or email ' + SALES_EMAIL + '.'
    },
    de: {
      chat: 'Live-Chat', label: 'Jetzt chatten', quote: 'Angebot anfordern',
      whatsapp: 'WhatsApp', head: 'RiGeBa Lighting',
      live: 'Online · {who} ist erreichbar', offline: 'Offline · KI-Assistent · Antwort per E-Mail in 24 h',
      onlinePlaceholder: 'Nachricht an unser Vertriebsteam…',
      offlinePlaceholder: 'Fragen zu MOQ, Lieferzeit, Datenblatt…',
      nowOnline: 'Unser Vertriebsteam ist jetzt online — Ihre Nachrichten gehen direkt dorthin.',
      nowOffline: 'Unser Vertriebsteam ist derzeit offline. Der KI-Assistent hilft, oder schreiben Sie an ' + SALES_EMAIL + '.'
    },
    es: {
      chat: 'Chat en vivo', label: 'Chatear con ventas', quote: 'Solicitar presupuesto',
      whatsapp: 'WhatsApp', head: 'RiGeBa Lighting',
      live: 'En línea · {who} está disponible', offline: 'Desconectado · Asistente IA · respuesta por correo en 24 h',
      onlinePlaceholder: 'Escriba a nuestro equipo de ventas…',
      offlinePlaceholder: 'Pregunte por MOQ, plazo o especificaciones…',
      nowOnline: 'Nuestro equipo de ventas está en línea — sus mensajes llegan directamente.',
      nowOffline: 'Nuestro equipo está desconectado. El asistente IA puede ayudar, o escriba a ' + SALES_EMAIL + '.'
    }
  })[LANG] || ({
    chat: 'Live Chat', label: 'Chat with us', quote: 'Get a Quote',
    whatsapp: 'WhatsApp', head: 'RiGeBa Lighting',
    live: 'Live · {who} is online', offline: 'Offline · AI assistant · 24h email reply',
    onlinePlaceholder: 'Chat with our sales team…',
    offlinePlaceholder: 'Ask about MOQ, lead time, specs…',
    nowOnline: 'Our sales team is now online — your messages go straight to them.',
    nowOffline: 'Our sales team is offline for now. The AI assistant will help, or email ' + SALES_EMAIL + '.'
  });

  var SVG_CHAT = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>';
  var SVG_CLOSE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
  var SVG_EXPAND = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
  var SVG_COLLAPSE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
  var SVG_WA = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.2-1.6-.8-.7.7c-1-.5-1.8-1.3-2.3-2.3l.7-.7-.8-1.6z"/></svg>';

  var QUICK = [
    'What is your MOQ?',
    'What is the lead time?',
    'Which certifications do you have?',
    'Do you support OEM?'
  ];

  var open = false;
  var expanded = false;
  var busy = false;
  var online = false;
  var handledBy = '';
  var sessionId = '';
  var lastSeq = 0;
  var rendered = {};
  var localPending = [];
  var pendingWait = null;
  var pollTimer = null;
  var unread = 0;
  var originalTitle = '';
  var els = {};
  var entryLeds = [];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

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
      '/* live chat entries */',
      '.sl-entry{display:inline-flex;align-items:center;gap:6px;border:0;background:none;cursor:pointer;',
      'font:inherit;color:inherit;text-decoration:none;white-space:nowrap}',
      '.sl-entry svg{display:block;flex:none}',
      '.sl-entry-led{width:7px;height:7px;border-radius:50%;background:#9aa4b2;display:inline-block;flex:none}',
      '.sl-entry-led.live{background:#22c55e;box-shadow:0 0 0 3px rgba(34,197,94,.22)}',
      '.sl-entry-top{padding:0 0 0 14px;margin-left:14px;border-left:1px solid rgba(255,255,255,.16);',
      'font-size:12px;color:#ff9b4a;font-weight:600}',
      '.sl-entry-top:hover{color:#ffb877}',
      '.sl-entry-header{border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.06);',
      'color:#fff;border-radius:6px;padding:9px 13px;font-size:13px;font-weight:600}',
      '.sl-entry-header:hover{background:rgba(255,255,255,.12);border-color:#ff6b00}',
      '.sl-mobar{display:none;position:fixed;left:0;right:0;bottom:0;z-index:9997;background:#0d1117;',
      'border-top:1px solid #262c36;padding:6px 8px calc(6px + env(safe-area-inset-bottom));',
      'grid-template-columns:1fr 1fr 1fr;gap:6px;box-shadow:0 -4px 16px rgba(0,0,0,.18)}',
      '.sl-mobar a,.sl-mobar button{display:flex;align-items:center;justify-content:center;gap:6px;',
      'min-height:42px;border-radius:8px;font:inherit;font-size:13px;font-weight:600;text-decoration:none;cursor:pointer}',
      '.sl-mobar-chat{background:#ff6b00;color:#fff;border:0}',
      '.sl-mobar-wa{background:#1f8a4c;color:#fff;text-decoration:none}',
      '.sl-mobar-quote{background:rgba(255,255,255,.09);color:#fff;text-decoration:none}',
      '@media (max-width:768px){.sl-mobar.on{display:grid}',
      '  .sl-asst{right:12px;bottom:74px}',
      '  .sl-asst-label{display:none!important}',
      '  .sl-asst-panel{bottom:130px!important;right:8px}',
      '  .sl-entry-header,.sl-entry-top{display:none!important}',
      '  body{padding-bottom:56px}}',
      '/* launcher */',
      '.sl-asst{position:fixed;right:18px;bottom:18px;z-index:9998;font-family:inherit;display:flex;',
      'align-items:center;gap:8px}',
      '.sl-asst-btn{position:relative;width:54px;height:54px;border-radius:50%;border:0;cursor:pointer;',
      'background:#ff6b00;color:#fff;line-height:54px;text-align:center;',
      'box-shadow:0 4px 16px rgba(0,0,0,.22);padding:0;display:flex;align-items:center;justify-content:center;flex:none}',
      '.sl-asst-btn:hover{background:#e85f00}',
      '.sl-asst-label{background:#fff;color:#222;border:1px solid #e3e3e3;border-radius:20px;',
      'padding:8px 13px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;',
      'box-shadow:0 3px 12px rgba(0,0,0,.14);white-space:nowrap;display:inline-flex;align-items:center;gap:6px}',
      '.sl-asst-label:hover{border-color:#ff6b00;color:#ff6b00}',
      '.sl-asst-label.off{display:none}',
      '.sl-asst-dot{position:absolute;top:-1px;right:-1px;width:14px;height:14px;border-radius:50%;',
      'background:#e5484d;border:2px solid #fff;font-size:0;display:none}',
      '.sl-asst-dot.on{display:block}',
      '.sl-asst-panel{display:none;position:fixed;right:18px;bottom:82px;width:360px;height:480px;',
      'max-width:calc(100vw - 36px);max-height:calc(100vh - 120px);background:#fff;border:1px solid #e3e3e3;',
      'border-radius:12px;box-shadow:0 10px 34px rgba(0,0,0,.18);flex-direction:column;overflow:hidden}',
      '.sl-asst-panel.on{display:flex}',
      '.sl-asst-panel.expanded{width:min(760px,calc(100vw - 36px));height:min(640px,calc(100vh - 120px))}',
      '.sl-asst-head{background:#0d1117;color:#fff;padding:12px 14px;font-size:14px;font-weight:600;',
      'display:flex;justify-content:space-between;align-items:center;gap:8px}',
      '.sl-asst-head span{font-size:11px;opacity:.8;font-weight:400;display:block}',
      '.sl-asst-status{display:inline-flex;align-items:center;gap:6px}',
      '.sl-asst-led{width:7px;height:7px;border-radius:50%;background:#9aa4b2;display:inline-block;flex:none}',
      '.sl-asst-led.live{background:#22c55e;box-shadow:0 0 0 3px rgba(34,197,94,.22)}',
      '.sl-asst-actions{display:flex;align-items:center;gap:2px;flex:none}',
      '.sl-asst-icon{background:none;border:0;color:#fff;cursor:pointer;padding:4px;line-height:0;opacity:.85}',
      '.sl-asst-icon:hover{opacity:1}',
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
    if (m) return decodeURIComponent(m[1]);
    if (window.__PRODUCT_ID__) return String(window.__PRODUCT_ID__);
    return '';
  }

  function push(who, text, meta) {
    var cls = who === 'me' ? 'me' : (who === 'human' ? 'human' : 'bot');
    var n = el('div', 'sl-msg ' + cls);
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
    for (var i = 0; i < entryLeds.length; i++) {
      entryLeds[i].className = 'sl-entry-led' + (online ? ' live' : '');
    }
    els.statusText.textContent = online
      ? T.live.replace('{who}', handledBy || 'our sales team')
      : T.offline;
    els.input.placeholder = online ? T.onlinePlaceholder : T.offlinePlaceholder;
    if (changed && els.body.childNodes.length) {
      note(online ? T.nowOnline : T.nowOffline);
    }
  }

  /** Render server-authoritative transcript in sequence, without duplicates. */
  function renderIncoming(messages) {
    if (!messages || !messages.length) return false;
    var gotRealReply = false;
    for (var i = 0; i < messages.length; i++) {
      var m = messages[i];
      var seq = Number(m.seq || 0);
      if (seq > lastSeq) lastSeq = seq;
      if (!seq || rendered[seq]) continue;
      rendered[seq] = true;
      var text = m.content || '';
      if (m.role === 'visitor') {
        var idx = -1;
        for (var j = 0; j < localPending.length; j++) {
          if (localPending[j].text === text) { idx = j; break; }
        }
        if (idx >= 0) { localPending.splice(idx, 1); continue; }
        push('me', text);
      } else if (m.role === 'human') {
        gotRealReply = true;
        push('human', text, (handledBy || 'Sales') + ' · Live');
      } else if (m.role === 'assistant') {
        gotRealReply = true;
        var node = push('bot', text);
        if (m.degraded) node.appendChild(el('div', 'sl-src', 'Answered from knowledge base'));
      }
    }
    if (gotRealReply) {
      if (pendingWait && pendingWait.parentNode) pendingWait.parentNode.removeChild(pendingWait);
      pendingWait = null;
      if (!open) {
        unread++;
        els.badge.className = 'sl-asst-dot on';
        if (!originalTitle) originalTitle = document.title;
        document.title = '● New chat reply — ' + originalTitle;
      }
      els.body.scrollTop = els.body.scrollHeight;
    }
    return gotRealReply;
  }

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
      })
      .catch(function () { /* transient network error: next tick retries */ });
  }

  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(poll, POLL_MS);
  }

  function refreshPresence() {
    return fetch(LIVE_ENDPOINT + '?sessionId=' + encodeURIComponent(getSessionId()), {
      headers: { 'accept': 'application/json' }
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return;
        setStatus(d.online, d.handledBy);
        renderIncoming(d.messages);
        startPolling();
      })
      .catch(function () { /* keep last known status; polling retries */ });
  }

  function ask(text, sku) {
    text = String(text || '').trim();
    if (!text || busy) return;

    var mine = push('me', text);
    localPending.push({ text: text, node: mine });
    els.input.value = '';
    setBusy(true);

    pendingWait = push('bot', online ? 'Sending…' : '…');

    fetch(LIVE_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionId: getSessionId(), message: text, lang: LANG,
        sku: sku || currentSku(), pageUrl: location.href,
        visitorId: sessionId, after: lastSeq
      })
    })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        if (d && d.sessionId) { sessionId = d.sessionId; saveSessionId(); }
        if (d && d.online !== undefined) setStatus(d.online, d.handledBy);
        var gotReal = renderIncoming(d && d.messages);
        if (!gotReal && pendingWait) {
          pendingWait.textContent = online
            ? 'Sent — our sales team will reply here shortly.'
            : "Sorry, I couldn't answer that.";
        }
        els.body.scrollTop = els.body.scrollHeight;
      })
      .catch(function () {
        if (pendingWait) {
          pendingWait.textContent =
            "I can't reach the chat right now. Please email " +
            SALES_EMAIL +
            ' and a sales engineer will reply within 24 hours.';
          pendingWait = null;
        }
      })
      .then(function () {
        setBusy(false);
        els.input.focus();
      });
  }

  function setExpanded(v) {
    expanded = !!v;
    els.panel.classList.toggle('expanded', expanded);
    els.expand.innerHTML = expanded ? SVG_COLLAPSE : SVG_EXPAND;
    els.expand.setAttribute('aria-label', expanded ? 'Shrink chat window' : 'Enlarge chat window');
    els.expand.title = expanded ? 'Shrink' : 'Enlarge';
    try { localStorage.setItem(EXPAND_KEY, expanded ? '1' : '0'); } catch (e) {}
  }

  function showPanel(v) {
    if (open === v) return;
    open = v;
    els.panel.classList.toggle('on', open);
    els.btn.innerHTML = open ? SVG_CLOSE : SVG_CHAT;
    els.btn.appendChild(els.badge);
    els.label.classList.toggle('off', open);
    if (open) {
      unread = 0;
      els.badge.className = 'sl-asst-dot';
      if (originalTitle) { document.title = originalTitle; originalTitle = ''; }
      refreshPresence();
      setTimeout(function () { els.input.focus(); }, 60);
    }
  }

  function toggle() { showPanel(!open); }

  function openChat(prefill) {
    showPanel(true);
    if (prefill) {
      els.input.value = String(prefill).slice(0, 400);
      setTimeout(function () { els.input.focus(); }, 80);
    }
  }

  /** Auto-inject entry points shared by every page. */
  function installEntries() {
    // 1) Top bar: append "Live Chat" next to Email / WhatsApp
    var topbar = document.querySelector('.topbar-inner');
    if (topbar && !topbar.querySelector('.sl-entry-top')) {
      var topBtn = el('button', 'sl-entry sl-entry-top');
      topBtn.type = 'button';
      topBtn.innerHTML = SVG_CHAT;
      topBtn.appendChild(el('span', 'sl-entry-led'));
      topBtn.appendChild(el('span', null, T.chat));
      topbar.appendChild(topBtn);
      entryLeds.push(topBtn.querySelector('.sl-entry-led'));
    }

    // 2) Header: "Live Chat" button next to "Get a Quote"
    var headerRight = document.querySelector('.header-right');
    if (headerRight && !headerRight.querySelector('.sl-entry-header')) {
      var headerBtn = el('button', 'sl-entry sl-entry-header');
      headerBtn.type = 'button';
      headerBtn.innerHTML = SVG_CHAT;
      headerBtn.appendChild(el('span', 'sl-entry-led'));
      headerBtn.appendChild(el('span', null, T.chat));
      var quote = headerRight.querySelector('.btn-primary');
      if (quote && quote.parentNode) quote.parentNode.insertBefore(headerBtn, quote);
      else headerRight.appendChild(headerBtn);
      entryLeds.push(headerBtn.querySelector('.sl-entry-led'));
    }

    // 3) Mobile sticky bar: Chat / WhatsApp / Quote
    if (!document.querySelector('.sl-mobar')) {
      var waHref = DEFAULT_WA;
      var waA = document.querySelector('[data-set="whatsapp"]');
      if (waA && waA.getAttribute('href')) waHref = waA.getAttribute('href');
      var quoteHref = (headerRight && headerRight.querySelector('.btn-primary'))
        ? headerRight.querySelector('.btn-primary').getAttribute('href')
        : (LANG === 'de' ? 'de/rfq.html' : (LANG === 'es' ? 'es/rfq.html' : 'rfq.html'));

      var bar = el('div', 'sl-mobar on');
      var bChat = el('button', 'sl-mobar-chat');
      bChat.type = 'button';
      bChat.innerHTML = SVG_CHAT + '<span>' + T.chat + '</span>';
      var bWa = el('a', 'sl-mobar-wa');
      bWa.href = waHref;
      bWa.target = '_blank';
      bWa.rel = 'noopener noreferrer';
      bWa.innerHTML = SVG_WA + '<span>' + T.whatsapp + '</span>';
      var bQuote = el('a', 'sl-mobar-quote');
      bQuote.href = quoteHref || 'rfq.html';
      bQuote.textContent = T.quote;
      bar.appendChild(bChat);
      bar.appendChild(bWa);
      bar.appendChild(bQuote);
      document.body.appendChild(bar);
    }

    // 4) Explicit [data-chat-open] elements on high-intent pages
    document.addEventListener('click', function (e) {
      var trigger = e.target && e.target.closest ? e.target.closest('[data-chat-open]') : null;
      if (!trigger) return;
      e.preventDefault();
      openChat(trigger.getAttribute('data-chat-prefill') || '');
    }, false);
  }

  function build() {
    css();
    getSessionId();
    var rememberedExpand = false;
    try { rememberedExpand = localStorage.getItem(EXPAND_KEY) === '1'; } catch (e) {}

    var root = el('div', 'sl-asst');
    var panel = el('div', 'sl-asst-panel');
    if (rememberedExpand) panel.classList.add('expanded');
    var head = el('div', 'sl-asst-head');

    var title = el('div');
    title.appendChild(document.createTextNode(T.head));
    var statusLine = el('span', 'sl-asst-status');
    var led = el('i', 'sl-asst-led');
    var statusText = el('span', null, 'Checking availability…');
    statusLine.appendChild(led);
    statusLine.appendChild(statusText);
    title.appendChild(statusLine);

    var actions = el('div', 'sl-asst-actions');
    var expand = el('button', 'sl-asst-icon', '');
    expand.type = 'button';
    expand.innerHTML = rememberedExpand ? SVG_COLLAPSE : SVG_EXPAND;
    expand.setAttribute('aria-label', rememberedExpand ? 'Shrink chat window' : 'Enlarge chat window');
    expand.title = rememberedExpand ? 'Shrink' : 'Enlarge';
    expand.onclick = function () { setExpanded(!expanded); };
    var close = el('button', 'sl-asst-icon', '×');
    close.type = 'button';
    close.style.fontSize = '20px';
    close.setAttribute('aria-label', 'Close');
    close.onclick = toggle;
    actions.appendChild(expand);
    actions.appendChild(close);

    head.appendChild(title);
    head.appendChild(actions);

    var body = el('div', 'sl-asst-body');
    var quick = el('div', 'sl-quick');
    var foot = el('div', 'sl-asst-foot');
    var input = el('input');
    input.type = 'text';
    input.placeholder = T.offlinePlaceholder;
    input.setAttribute('aria-label', 'Your question');
    var send = el('button', 'sl-send', 'Send');
    send.type = 'button';

    foot.appendChild(input);
    foot.appendChild(send);

    panel.appendChild(head);
    panel.appendChild(body);
    panel.appendChild(quick);
    panel.appendChild(foot);

    var btn = el('button', 'sl-asst-btn', '');
    btn.type = 'button';
    btn.innerHTML = SVG_CHAT;
    btn.setAttribute('aria-label', 'Chat with sales');
    btn.onclick = toggle;
    var badge = el('span', 'sl-asst-dot', 'New message');
    btn.appendChild(badge);
    var label = el('button', 'sl-asst-label');
    label.type = 'button';
    label.innerHTML = '<i class="sl-entry-led"></i><span>' + T.label + '</span>';
    label.onclick = function () { openChat(); };
    entryLeds.push(label.querySelector('.sl-entry-led'));

    root.appendChild(label);
    root.appendChild(panel);
    root.appendChild(btn);
    document.body.appendChild(root);

    els = {
      panel: panel, body: body, input: input, send: send, btn: btn,
      label: label, led: led, statusText: statusText, badge: badge, expand: expand
    };
    expanded = rememberedExpand;

    QUICK.forEach(function (q) {
      var c = el('button', 'sl-chip', q);
      c.type = 'button';
      c.onclick = function () { ask(q); };
      quick.appendChild(c);
    });

    send.onclick = function () { ask(input.value); };
    input.onkeydown = function (e) {
      if (e.key === 'Enter') { e.preventDefault(); ask(input.value); }
    };

    installEntries();
    startPolling();
    refreshPresence();
  }

  window.RiGeBaChat = {
    open: openChat,
    ask: ask,
    getStatus: function () { return { online: online, handledBy: handledBy, sessionId: sessionId }; }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build);
  } else {
    build();
  }
})();
