/**
 * RiGeBa Lighting live chat + sales assistant widget (v19).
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
 * v19 adds:
 *   - drag handle to resize the chat window (width + height, remembered)
 * v18 adds:
 *   - category / subcategory cascading filters in the model picker
 *   - fixes click-outside collapse while selecting models (capture-phase
 *     source tracking, immune to list re-rendering detaching the target)
 * v17 adds:
 *   - selected model(s) travel with each message (visitor + agent console),
 *     with multi-select, replace/clear, and per-message product cards
 *   - date + local time on every chat turn
 *   - click outside the chat window collapses it
 * v16 already had:
 *   - two-line auto-scrollable composer (Enter sends, Shift+Enter new line)
 *   - screenshot paste + file picker via the existing R2 /api/upload endpoint
 *   - product-aware consultation: auto-detects the current product page,
 *     lets the buyer pick any of the 741 models, attaches product context to
 *     every message, and offers one-click quote-basket consultation
 *
 * Entry points (all wired automatically by this file, on every page that
 * loads it):
 *   1. Floating launcher + "Chat with us" label, bottom right
 *   2. Header "Live Chat" button next to "Get a Quote" (desktop)
 *   3. Sticky mobile action bar: Chat / WhatsApp / Quote (<= 768px)
 *   4. Any element with [data-chat-open], optionally with data-chat-prefill
 *      and data-chat-sku (used by product pages, RFQ, contact, finder)
 *   5. Public API: window.RiGeBaChat.open(prefill)
 */
(function () {
  'use strict';

  var LIVE_ENDPOINT = '/api/live-chat';
  var UPLOAD_ENDPOINT = '/api/upload';
  var CATALOG_ENDPOINT = '/data/products.json';
  var SALES_EMAIL = 'sales20@rigelighting.com';
  var DEFAULT_WA = 'https://wa.me/8613430262182';
  var SESSION_KEY = 'sl_chat_session';
  var EXPAND_KEY = 'sl_chat_expanded';
  var SIZE_KEY = 'sl_chat_size';
  var SESSION_MAX_MS = 24 * 60 * 60 * 1000;
  var POLL_MS = 5000;
  var MAX_FILES = 5;
  var MAX_PRODUCTS = 8;
  var MAX_BYTES = 10 * 1024 * 1024;
  var ALLOWED_EXT = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic',
    'dwg', 'dxf', 'skp', 'rvt', 'ies', 'zip', 'rar', '7z',
    'xlsx', 'xls', 'csv', 'ods', 'doc', 'docx', 'odt', 'ppt', 'pptx', 'txt', 'rtf'];

  var LANG = (document.documentElement.lang || 'en').slice(0, 2).toLowerCase();
  var T = ({
    en: {
      chat: 'Live Chat', label: 'Chat with us', quote: 'Get a Quote',
      whatsapp: 'WhatsApp', head: 'RiGeBa Lighting',
      live: 'Live · {who} is online', offline: 'Offline · AI assistant · 24h email reply',
      onlinePlaceholder: 'Chat with our sales team…',
      offlinePlaceholder: 'Ask about MOQ, lead time, specs…',
      nowOnline: 'Our sales team is now online — your messages go straight to them.',
      nowOffline: 'Our sales team is offline for now. The AI assistant will help, or email ' + SALES_EMAIL + '.',
      attach: 'Attach file / paste screenshot', product: 'Select model',
      searchModel: 'Search model or keyword…', noModel: 'No matching model found',
      allCat: 'All categories', allSub: 'All subcategories', shown: '{n} models',
      uploadFail: 'Could not upload {name}.', maxFiles: 'Up to 5 files per message. Please email larger batches to ' + SALES_EMAIL + '.',
      badFile: 'Unsupported or too large: {name} (max 10 MB, PDF / image / CAD / Office).',
      quoteList: 'Ask about my quote list',
      enterHint: 'Enter to send · Shift+Enter for new line',
      done: 'Done', clear: 'Clear', clearAll: 'Clear all'
    },
    de: {
      chat: 'Live-Chat', label: 'Jetzt chatten', quote: 'Angebot anfordern',
      whatsapp: 'WhatsApp', head: 'RiGeBa Lighting',
      live: 'Online · {who} ist erreichbar', offline: 'Offline · KI-Assistent · Antwort per E-Mail in 24 h',
      onlinePlaceholder: 'Nachricht an unser Vertriebsteam…',
      offlinePlaceholder: 'Fragen zu MOQ, Lieferzeit, Datenblatt…',
      nowOnline: 'Unser Vertriebsteam ist jetzt online — Ihre Nachrichten gehen direkt dorthin.',
      nowOffline: 'Unser Vertriebsteam ist derzeit offline. Der KI-Assistent hilft, oder schreiben Sie an ' + SALES_EMAIL + '.',
      attach: 'Datei anhängen / Screenshot einfügen', product: 'Modell wählen',
      searchModel: 'Modell oder Stichwort suchen…', noModel: 'Kein passendes Modell gefunden',
      allCat: 'Alle Kategorien', allSub: 'Alle Unterkategorien', shown: '{n} Modelle',
      uploadFail: '{name} konnte nicht hochgeladen werden.',
      maxFiles: 'Maximal 5 Dateien pro Nachricht. Größere Sendungen bitte an ' + SALES_EMAIL + '.',
      badFile: 'Nicht unterstützt oder zu groß: {name} (max. 10 MB, PDF / Bild / CAD / Office).',
      quoteList: 'Zu meiner Angebotsliste fragen',
      enterHint: 'Enter zum Senden · Shift+Enter für neue Zeile',
      done: 'Fertig', clear: 'Leeren', clearAll: 'Alle leeren'
    },
    es: {
      chat: 'Chat en vivo', label: 'Chatear con ventas', quote: 'Solicitar presupuesto',
      whatsapp: 'WhatsApp', head: 'RiGeBa Lighting',
      live: 'En línea · {who} está disponible', offline: 'Desconectado · Asistente IA · respuesta por correo en 24 h',
      onlinePlaceholder: 'Escriba a nuestro equipo de ventas…',
      offlinePlaceholder: 'Pregunte por MOQ, plazo o especificaciones…',
      nowOnline: 'Nuestro equipo de ventas está en línea — sus mensajes llegan directamente.',
      nowOffline: 'Nuestro equipo está desconectado. El asistente IA puede ayudar, o escriba a ' + SALES_EMAIL + '.',
      attach: 'Adjuntar archivo / pegar captura', product: 'Elegir modelo',
      searchModel: 'Buscar modelo o palabra clave…', noModel: 'No se encontró ningún modelo',
      allCat: 'Todas las categorías', allSub: 'Todas las subcategorías', shown: '{n} modelos',
      uploadFail: 'No se pudo subir {name}.',
      maxFiles: 'Hasta 5 archivos por mensaje. Envíe lotes mayores a ' + SALES_EMAIL + '.',
      badFile: 'No admitido o demasiado grande: {name} (máx. 10 MB, PDF / imagen / CAD / Office).',
      quoteList: 'Consultar mi lista de presupuesto',
      enterHint: 'Enter para enviar · Shift+Enter para salto de línea',
      done: 'Listo', clear: 'Limpiar', clearAll: 'Limpiar todo'
    }
  })[LANG] || ({
    chat: 'Live Chat', label: 'Chat with us', quote: 'Get a Quote',
    whatsapp: 'WhatsApp', head: 'RiGeBa Lighting',
    live: 'Live · {who} is online', offline: 'Offline · AI assistant · 24h email reply',
    onlinePlaceholder: 'Chat with our sales team…',
    offlinePlaceholder: 'Ask about MOQ, lead time, specs…',
    nowOnline: 'Our sales team is now online — your messages go straight to them.',
    nowOffline: 'Our sales team is offline for now. The AI assistant will help, or email ' + SALES_EMAIL + '.',
    attach: 'Attach file / paste screenshot', product: 'Select model',
    searchModel: 'Search model or keyword…', noModel: 'No matching model found',
    allCat: 'All categories', allSub: 'All subcategories', shown: '{n} models',
    uploadFail: 'Could not upload {name}.', maxFiles: 'Up to 5 files per message. Please email larger batches to ' + SALES_EMAIL + '.',
    badFile: 'Unsupported or too large: {name} (max 10 MB, PDF / image / CAD / Office).',
    quoteList: 'Ask about my quote list',
    enterHint: 'Enter to send · Shift+Enter for new line',
    done: 'Done', clear: 'Clear', clearAll: 'Clear all'
  });

  var SVG_CHAT = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>';
  var SVG_EXPAND = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
  var SVG_COLLAPSE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
  var SVG_WA = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.2-1.6-.8-.7.7c-1-.5-1.8-1.3-2.3-2.3l.7-.7-.8-1.6z"/></svg>';
  var SVG_CLIP = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';
  var SVG_BOX = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>';

  var QUICK = [
    'What is your MOQ?',
    'What is the lead time?',
    'Which certifications do you have?',
    'Do you support OEM?'
  ];

  var open = false;
  var expanded = false;
  var customSize = null;
  var resizing = null;
  var busy = false;
  var uploading = false;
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
  var lastOpenAt = 0;
  var els = {};
  var entryLeds = [];
  var activeProducts = [];
  var activeCategory = '';
  var catalogPromise = null;
  var pendingFiles = [];
  var pickerOpen = false;
  var pickerSelected = {};
  var pickerCat = '';
  var pickerSub = '';
  // Click events whose capture phase saw an origin inside the widget. Bubble
  // handlers (e.g. selecting a model) may detach e.target while re-rendering,
  // so closest() on the bubble-phase target cannot be trusted alone.
  var insideClicks = typeof WeakSet === 'function' ? new WeakSet() : null;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function parseArr(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v;
    try { var a = JSON.parse(v); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }

  /** Server timestamps are UTC ("YYYY-MM-DD HH:MM:SS.mmm"); render in local time. */
  function fmtTime(v) {
    var s = String(v || '').trim();
    if (!s) return '';
    var iso = s.replace(' ', 'T');
    if (!/(Z|[+-]\d{2}:?\d{2})$/.test(iso)) iso += 'Z';
    var dt = new Date(iso);
    if (isNaN(dt.getTime())) return '';
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return dt.getFullYear() + '-' + p(dt.getMonth() + 1) + '-' + p(dt.getDate()) +
      ' ' + p(dt.getHours()) + ':' + p(dt.getMinutes());
  }

  function prodKey(list) {
    return (list || []).map(function (p) { return p.model || p.id || ''; }).join(',');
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

  function param(name) {
    var m = location.search.match(new RegExp('[?&]' + name + '=([^&]+)'));
    return m ? decodeURIComponent(m[1]) : '';
  }

  function currentSku() {
    return param('sku') || param('model') || (window.__PRODUCT_ID__ ? String(window.__PRODUCT_ID__) : '');
  }

  function imgPath(p) {
    if (!p) return '';
    return p.charAt(0) === '/' ? p : '/' + p;
  }

  function fmtSize(n) {
    n = Number(n || 0);
    if (!n) return '';
    return n < 1024 ? n + ' B' : (n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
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
      '  .sl-entry-header{display:none!important}',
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
      '.sl-asst-resize{position:absolute;left:-3px;top:-3px;width:22px;height:22px;',
      'cursor:nwse-resize;z-index:2;touch-action:none}',
      '.sl-asst-resize::after{content:"";position:absolute;left:5px;top:5px;width:10px;height:10px;',
      'border-left:2px solid #fff;border-top:2px solid #fff;border-radius:2px 0 0 0;opacity:.6}',
      '.sl-asst-resize:hover::after{opacity:1}',
      '.sl-asst-head{background:#0d1117;color:#fff;padding:12px 14px;font-size:14px;font-weight:600;',
      'display:flex;justify-content:space-between;align-items:center;gap:8px;flex:none}',
      '.sl-asst-head span{font-size:11px;opacity:.8;font-weight:400;display:block}',
      '.sl-asst-status{display:inline-flex;align-items:center;gap:6px}',
      '.sl-asst-led{width:7px;height:7px;border-radius:50%;background:#9aa4b2;display:inline-block;flex:none}',
      '.sl-asst-led.live{background:#22c55e;box-shadow:0 0 0 3px rgba(34,197,94,.22)}',
      '.sl-asst-actions{display:flex;align-items:center;gap:2px;flex:none}',
      '.sl-asst-icon{background:none;border:0;color:#fff;cursor:pointer;padding:4px;line-height:0;opacity:.85}',
      '.sl-asst-icon:hover{opacity:1}',
      '.sl-asst-body{flex:1;min-height:0;overflow-y:auto;padding:12px;background:#fafafa;font-size:13px;line-height:1.55}',
      '.sl-msg{margin-bottom:10px;max-width:88%;padding:8px 11px;border-radius:10px;white-space:pre-wrap;word-break:break-word}',
      '.sl-msg.me{background:#ff6b00;color:#fff;margin-left:auto;border-bottom-right-radius:3px}',
      '.sl-msg.bot{background:#fff;border:1px solid #e6e6e6;color:#222;border-bottom-left-radius:3px}',
      '.sl-msg.human{background:#eef9f0;border:1px solid #bfe6c8;color:#123;border-bottom-left-radius:3px}',
      '.sl-meta-line{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:3px}',
      '.sl-msg .sl-who{font-size:10px;text-transform:uppercase;letter-spacing:.4px;opacity:.65}',
      '.sl-msg .sl-time{font-size:10px;opacity:.62;letter-spacing:.2px;font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.sl-msg.me .sl-time{opacity:.82}',
      '.sl-prod-row{display:flex;flex-direction:column;gap:4px;margin-top:7px;white-space:normal}',
      '.sl-prod-chip{display:flex;align-items:center;gap:6px;padding:4px 6px;border-radius:6px;',
      'background:rgba(255,255,255,.22);border:1px solid rgba(255,255,255,.28);max-width:100%}',
      '.sl-msg.bot .sl-prod-chip,.sl-msg.human .sl-prod-chip{background:#fff7f0;border-color:#ffd9b8}',
      '.sl-prod-chip img{width:22px;height:22px;object-fit:contain;background:#fff;border-radius:3px;flex:none}',
      '.sl-prod-chip span{min-width:0;display:block}',
      '.sl-prod-chip b{display:block;font-size:11px;line-height:1.25}',
      '.sl-prod-chip em{display:block;font-size:10px;opacity:.82;font-style:normal;',
      'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px}',
      '.sl-att-row{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}',
      '.sl-att-chip{display:inline-flex;align-items:center;gap:5px;font-size:11px;line-height:1.3;',
      'background:rgba(255,255,255,.22);border:1px solid rgba(255,255,255,.3);border-radius:6px;padding:3px 7px;max-width:100%}',
      '.sl-msg.bot .sl-att-chip,.sl-msg.human .sl-att-chip{background:#f3f4f6;border-color:#e2e5ea;color:#333}',
      '.sl-att-chip img{width:20px;height:20px;object-fit:cover;border-radius:3px;flex:none}',
      '.sl-att-media{display:block;max-width:100%}',
      '.sl-att-media img{display:block;max-width:250px;max-height:210px;border-radius:8px;border:1px solid #e2e5ea;background:#fff;cursor:zoom-in}',
      '.sl-att-media video{display:block;max-width:100%;max-height:300px;width:auto;border-radius:8px;border:1px solid #e2e5ea;background:#000}',
      '.sl-vidwrap{position:relative;display:inline-block;max-width:100%}',
      '.sl-vid-fs{position:absolute;top:8px;right:8px;width:34px;height:34px;display:flex;align-items:center;justify-content:center;',
      'padding:0;border:1px solid rgba(255,255,255,.4);border-radius:8px;background:rgba(10,12,16,.62);color:#fff;cursor:pointer;z-index:2;line-height:0}',
      '.sl-vid-fs:hover,.sl-vid-fs:focus-visible{background:rgba(255,107,0,.92);border-color:#ff6b00;outline:none}',
      '.sl-vid-fs svg{display:block}',
      '.sl-att-media video:fullscreen,.sl-att-media video:-webkit-full-screen{max-width:none;max-height:none;width:100%;height:100%;border:0;border-radius:0;object-fit:contain;background:#000}',
      'a.sl-att-chip{text-decoration:none;color:inherit;cursor:pointer}',
      'a.sl-att-chip:hover{border-color:#ff6b00;color:#ff6b00}',
      '.sl-lightbox{position:fixed;inset:0;z-index:10001;background:rgba(10,12,16,.85);',
      'display:flex;align-items:center;justify-content:center;cursor:zoom-out;padding:28px}',
      '.sl-lightbox img{max-width:min(94vw,1080px);max-height:88vh;border-radius:10px;',
      'box-shadow:0 14px 52px rgba(0,0,0,.55);background:#fff}',
      '.sl-prod-chip{cursor:pointer}',
      '.sl-prod-chip a{color:inherit;text-decoration:none}',
      '.sl-note{font-size:11px;color:#888;text-align:center;margin:4px 0 10px}',
      '.sl-quick{padding:8px 12px 0;display:flex;flex-wrap:wrap;gap:6px;flex:none;max-height:96px;overflow-y:auto}',
      '.sl-chip{border:1px solid #ff6b00;color:#ff6b00;background:#fff;border-radius:14px;',
      'padding:5px 10px;font-size:12px;cursor:pointer}',
      '.sl-chip:hover{background:#fff3e8}',
      '.sl-asst-foot{border-top:1px solid #ececec;padding:8px;background:#fff;flex:none;display:flex;flex-direction:column;gap:6px}',
      '.sl-asst-tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
      '.sl-tool-btn{display:inline-flex;align-items:center;gap:4px;border:1px solid #e2e2e2;background:#fff;',
      'color:#555;border-radius:6px;padding:3px 7px;font:inherit;font-size:11px;cursor:pointer;line-height:1.4}',
      '.sl-tool-btn:hover{border-color:#ff6b00;color:#ff6b00;background:#fff7f0}',
      '.sl-asst-ctx{display:none;flex-wrap:wrap;gap:5px}',
      '.sl-asst-ctx.on{display:flex}',
      '.sl-ctx-item{display:inline-flex;align-items:center;gap:6px;background:#fff7f0;border:1px solid #ffd9b8;',
      'border-radius:7px;padding:3px 5px 3px 4px;font-size:11px;color:#222;max-width:100%}',
      '.sl-ctx-item img{width:26px;height:26px;object-fit:contain;background:#fff;border-radius:4px;flex:none}',
      '.sl-ctx-item .ct{min-width:0;max-width:180px}',
      '.sl-ctx-item .ct b{display:block;color:#ff6b00;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.sl-ctx-item .ct span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#555;font-size:10px}',
      '.sl-ctx-item .x,.sl-ctx-clear{border:0;background:none;color:#999;cursor:pointer;font-size:15px;padding:0 3px}',
      '.sl-ctx-clear{font-size:11px;color:#ff6b00;align-self:center;padding:0 5px}',
      '.sl-asst-files{display:flex;flex-wrap:wrap;gap:5px}',
      '.sl-asst-files:empty{display:none}',
      '.sl-file-chip{display:inline-flex;align-items:center;gap:5px;background:#f3f4f6;border:1px solid #e2e5ea;',
      'border-radius:6px;padding:3px 7px;font-size:11px;color:#333;max-width:100%}',
      '.sl-file-chip img{width:22px;height:22px;object-fit:cover;border-radius:3px;flex:none}',
      '.sl-file-chip .x{border:0;background:none;color:#888;cursor:pointer;font-weight:700;padding:0 2px;font-size:13px}',
      '.sl-asst-row{display:flex;gap:6px;align-items:stretch}',
      '.sl-asst-input{flex:1;min-width:0;height:54px;min-height:54px;max-height:54px;resize:none;',
      'overflow-y:auto;line-height:1.4;padding:7px 9px;border:1px solid #ddd;border-radius:8px;',
      'font:inherit;font-size:13px;outline:none;background:#fff;color:#222;box-sizing:border-box}',
      '.sl-asst-input:focus{border-color:#ff6b00}',
      '.sl-send{background:#ff6b00;border:0;color:#fff;border-radius:8px;padding:0 15px;cursor:pointer;',
      'font:inherit;font-size:13px;font-weight:600;flex:none}',
      '.sl-send:disabled{opacity:.5;cursor:default}',
      '.sl-file-input{display:none}',
      '.sl-picker{display:none;flex:1;min-height:0;flex-direction:column;background:#fff}',
      '.sl-picker.on{display:flex}',
      '.sl-picker-head{padding:8px 10px;border-bottom:1px solid #eee;display:flex;gap:6px;align-items:center}',
      '.sl-picker-head input{flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:6px 8px;font:inherit;font-size:12px}',
      '.sl-picker-head button{border:1px solid #ddd;background:#fff;border-radius:6px;cursor:pointer;font-size:12px;padding:5px 8px;white-space:nowrap}',
      '.sl-picker-head .sl-picker-done{background:#ff6b00;border-color:#ff6b00;color:#fff;font-weight:600}',
      '.sl-picker-filters{display:flex;align-items:center;gap:6px;padding:7px 10px;border-bottom:1px solid #eee;background:#fafafa;flex:none}',
      '.sl-picker-filters select{flex:1;min-width:0;max-width:46%;border:1px solid #ddd;border-radius:6px;',
      'padding:5px 6px;font:inherit;font-size:11px;background:#fff;color:#333;cursor:pointer}',
      '.sl-picker-filters select:focus{outline:none;border-color:#ff6b00}',
      '.sl-picker-count{font-size:10px;color:#888;white-space:nowrap;flex:none;font-variant-numeric:tabular-nums}',
      '.sl-picker-list{overflow-y:auto;flex:1;min-height:0}',
      '.sl-pitem{display:flex;align-items:center;gap:8px;padding:7px 10px;border-bottom:1px solid #f0f0f0;cursor:pointer}',
      '.sl-pitem:hover,.sl-pitem.sel{background:#fff7f0}',
      '.sl-pitem img{width:36px;height:36px;object-fit:contain;background:#fafafa;border-radius:4px;flex:none}',
      '.sl-pitem .pm{flex:1;min-width:0}',
      '.sl-pitem .pm b{display:block;font-size:11px;color:#ff6b00}',
      '.sl-pitem .pm span{display:block;font-size:12px;color:#222;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.sl-pitem .pm i{display:block;font-size:10px;color:#999;font-style:normal;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.sl-pitem .pp{font-size:11px;color:#888;flex:none}',
      '.sl-pick-mark{width:20px;height:20px;border-radius:50%;border:1px solid #ddd;color:#999;',
      'display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex:none}',
      '.sl-pitem.sel .sl-pick-mark{background:#ff6b00;border-color:#ff6b00;color:#fff}',
      '.sl-picker-empty{padding:24px;text-align:center;color:#999;font-size:12px}',
      '.sl-src{font-size:11px;color:#888;margin-top:4px}'
    ].join('');
    document.head.appendChild(s);
  }

  /** Public URL for a chat attachment. uploads/chat/… files (agent-sent or
   *  visitor chat uploads) are served inline by /api/chat-file; RFQ uploads
   *  stay private. */
  function attUrl(f) {
    if (f && f._url) return f._url;
    var k = (f && f.key) || '';
    if (k.indexOf('uploads/chat/') === 0) {
      return '/api/chat-file?key=' + encodeURIComponent(k);
    }
    return '';
  }

  /** Product page URL resolved from the catalog (id may differ from the model slug). */
  function prodLink(p) {
    if (p && p.url) return p.url;
    var cat = window.__SL_CHAT_CATALOG__ || [];
    var model = (p && (p.model || p.id)) || '';
    for (var i = 0; i < cat.length; i++) {
      if (cat[i].model === model && cat[i].category && cat[i].id) {
        return '/products/' + cat[i].category + '/' + cat[i].id;
      }
    }
    if (p && p.category && model) {
      return '/products/' + p.category + '/' + String(model).toLowerCase();
    }
    return '';
  }

  /** Attachment chips rendered inside a message bubble. Images the buyer can
   *  view inline, videos play in place, other files stay as chips. */
  function attRow(files) {
    if (!files || !files.length) return '';
    var html = '<div class="sl-att-row">' + files.map(function (f) {
      if (!f) return '';
      var url = attUrl(f);
      var name = escHtml(f.name || 'file');
      var size = f.size ? ' · ' + fmtSize(f.size) : '';
      var kind = String((f && f.type) || '');
      var nm = String((f && f.name) || '').toLowerCase();
      var isImg = kind.indexOf('image/') === 0 || /\.(png|jpe?g|webp|gif)$/i.test(nm);
      var isVid = kind.indexOf('video/') === 0 || /\.(mp4|mov|m4v|webm)$/i.test(nm);
      if (url && isImg) {
        return '<a class="sl-att-media sl-zoom" href="' + escHtml(url) + '">' +
          '<img src="' + escHtml(url) + '" alt="' + name + '" loading="lazy" /></a>';
      }
      if (url && isVid) {
        var poster = f.poster ? attUrl({ key: f.poster }) : '';
        return '<div class="sl-att-media sl-vidwrap"><video src="' + escHtml(url) + '"' +
          (poster ? ' poster="' + escHtml(poster) + '"' : '') +
          ' controls preload="metadata" playsinline webkit-playsinline></video>' +
          '<button type="button" class="sl-vid-fs" aria-label="Fullscreen" title="Fullscreen">' +
          '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M4 4h6v2H6v4H4V4zm10 0h6v6h-2V6h-4V4zM4 14h2v4h4v2H4v-6zm14 0h2v6h-6v-2h4v-4z"/></svg>' +
          '</button></div>';
      }
      var thumb = f._url && isImg ? '<img src="' + escHtml(f._url) + '" alt="" />' : '';
      var chipInner = thumb + '📎 ' + name + size;
      if (url) {
        return '<a class="sl-att-chip" href="' + escHtml(url) + '" download="' +
          escHtml((f && f.name) || 'file') + '">' + chipInner + '</a>';
      }
      return '<span class="sl-att-chip">' + chipInner + '</span>';
    }).join('') + '</div>';
    return html;
  }

  /** Product cards rendered inside a message bubble, one per selected model. */
  function prodRow(products) {
    if (!products || !products.length) return '';
    return '<div class="sl-prod-row">' + products.slice(0, MAX_PRODUCTS).map(function (p) {
      var img = p.image ? '<img src="' + escHtml(imgPath(p.image)) + '" alt="" />' : '';
      var model = escHtml(p.model || p.id || '');
      var name = p.name ? '<em>' + escHtml(p.name) + '</em>' : '';
      var inner = '<span><b>' + model + '</b>' + name + '</span>';
      var url = prodLink(p);
      return url
        ? '<a class="sl-prod-chip" href="' + escHtml(url) + '" target="_blank" rel="noopener">' + img + inner + '</a>'
        : '<span class="sl-prod-chip">' + img + inner + '</span>';
    }).join('') + '</div>';
  }

  function push(who, text, meta, files, products, createdAt) {
    var cls = who === 'me' ? 'me' : (who === 'human' ? 'human' : 'bot');
    var n = el('div', 'sl-msg ' + cls);
    var line = el('div', 'sl-meta-line');
    if (meta && who === 'human') line.appendChild(el('span', 'sl-who', meta));
    var ts = fmtTime(createdAt);
    if (ts) line.appendChild(el('span', 'sl-time', ts));
    if (line.childNodes.length) n.appendChild(line);
    var showText = String(text || '');
    if (files && files.length) {
      // Media is rendered as thumbnails below; drop the redundant
      // "[Attached: name]" markers the agent console puts in the text.
      showText = showText.replace(/\[Attached:[^\]]*\]\s*/g, '').trim();
    }
    if (showText) n.appendChild(document.createTextNode(showText));
    if (products && products.length) {
      var pw = document.createElement('div');
      pw.innerHTML = prodRow(products);
      while (pw.firstChild) n.appendChild(pw.firstChild);
    }
    if (files && files.length) {
      var wrap = document.createElement('div');
      wrap.innerHTML = attRow(files);
      while (wrap.firstChild) n.appendChild(wrap.firstChild);
    }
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

  function updateSendState() {
    els.send.disabled = busy || uploading;
    els.input.disabled = busy || uploading;
    els.send.textContent = uploading ? '↑' : (busy ? '…' : 'Send');
  }

  function setBusy(v) {
    busy = v;
    updateSendState();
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
      var ps = parseArr(m.products);
      var atts = parseArr(m.attachments);
      if (m.role === 'visitor') {
        var key = prodKey(ps);
        var idx = -1;
        for (var j = 0; j < localPending.length; j++) {
          if (localPending[j].text === text && localPending[j].pkey === key &&
              localPending[j].files === atts.length) { idx = j; break; }
        }
        if (idx >= 0) { localPending.splice(idx, 1); continue; }
        push('me', text, null, atts, ps, m.created_at);
      } else if (m.role === 'human') {
        gotRealReply = true;
        if (m.recalled) {
          // Scrubbed server-side on recall; render the placeholder only.
          push('human', '↩ This message was recalled', (handledBy || 'Sales') + ' · Live', null, null, m.created_at);
        } else {
          push('human', text, (handledBy || 'Sales') + ' · Live', atts, ps, m.created_at);
        }
      } else if (m.role === 'assistant') {
        gotRealReply = true;
        var node = push('bot', text, null, atts, ps, m.created_at);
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
    // Never wake the API for a background tab: chat replies are still fetched
    // the moment the buyer returns (visibilitychange handler below).
    if (!sessionId || document.hidden) return;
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

  // Polling is started only once the visitor opens the widget or sends a
  // message. Previously every page view polled every 3s forever, which for
  // hundreds of daily visitors (and robots) burned the D1 row-read quota.
  function pollDelay() { return open ? POLL_MS : 30000; }

  function startPolling() {
    if (pollTimer) return;
    var tick = function () {
      poll();
      pollTimer = setTimeout(tick, pollDelay());
    };
    pollTimer = setTimeout(tick, pollDelay());
  }

  function stopPolling() {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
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
      })
      .catch(function () { /* keep last known status; polling retries */ });
  }

  // ------------------------------------------------------------ attachments
  function extOf(name) {
    var m = /\.([A-Za-z0-9]{1,8})$/.exec(String(name || ''));
    return m ? m[1].toLowerCase() : '';
  }

  function renderPendingFiles() {
    els.files.innerHTML = '';
    pendingFiles.forEach(function (f, idx) {
      var chip = el('span', 'sl-file-chip');
      if (f._url) {
        var im = el('img');
        im.src = f._url;
        im.alt = '';
        chip.appendChild(im);
      }
      chip.appendChild(document.createTextNode('📎 ' + (f.name || 'file') + (f.size ? ' · ' + fmtSize(f.size) : '')));
      var x = el('button', 'x', '×');
      x.type = 'button';
      x.setAttribute('aria-label', 'Remove attachment');
      x.onclick = function () {
        if (f._url && URL.revokeObjectURL) URL.revokeObjectURL(f._url);
        pendingFiles.splice(idx, 1);
        renderPendingFiles();
      };
      chip.appendChild(x);
      els.files.appendChild(chip);
    });
  }

  function addFiles(list) {
    var arr = Array.prototype.slice.call(list || []);
    if (!arr.length) return;
    if (pendingFiles.length + arr.length > MAX_FILES) {
      note(T.maxFiles);
      return;
    }
    var good = [];
    arr.forEach(function (f) {
      var e = extOf(f.name);
      if (ALLOWED_EXT.indexOf(e) === -1 || f.size > MAX_BYTES) {
        note(T.badFile.replace('{name}', f.name || 'file'));
      } else {
        good.push(f);
      }
    });
    if (!good.length) return;

    uploading = true;
    updateSendState();
    // Sequential: concurrent PUTs hit the endpoint's own rate limiter.
    var chain = Promise.resolve();
    good.forEach(function (f) {
      chain = chain.then(function () {
        var fd = new FormData();
        // scope=chat keeps live-chat media under uploads/chat/… so both sides
        // can view it via /api/chat-file. RFQ drawings (inquiry form) stay private.
        fd.append('scope', 'chat');
        fd.append('file', f, f.name || 'image.png');
        return fetch(UPLOAD_ENDPOINT, { method: 'POST', body: fd })
          .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
          .then(function (d) {
            if (d && d.ok && d.files && d.files[0]) {
              var desc = d.files[0];
              desc._url = (URL.createObjectURL && /^image\//.test(f.type))
                ? URL.createObjectURL(f) : '';
              pendingFiles.push(desc);
              renderPendingFiles();
            } else {
              note(T.uploadFail.replace('{name}', f.name || 'file') +
                (d && d.error ? ' ' + d.error : ''));
            }
          })
          .catch(function () {
            note(T.uploadFail.replace('{name}', f.name || 'file'));
          });
      });
    });
    chain.then(function () {
      uploading = false;
      updateSendState();
      els.input.focus();
    });
  }

  // ------------------------------------------------------------ product info
  function loadCatalog() {
    if (catalogPromise) return catalogPromise;
    catalogPromise = fetch(CATALOG_ENDPOINT, { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        window.__SL_CHAT_CATALOG__ = (d && d.products) || [];
        if (d && d.categories) window.__SL_CHAT_CATEGORIES__ = d.categories;
        if (d && d.subcategories) window.__SL_CHAT_SUBCATEGORIES__ = d.subcategories;
        return window.__SL_CHAT_CATALOG__;
      })
      .catch(function () { return window.__SL_CHAT_CATALOG__ || []; });
    return catalogPromise;
  }

  function renderCtx() {
    els.ctx.innerHTML = '';
    if (!activeProducts.length) {
      els.ctx.classList.remove('on');
      els.prodBtn.lastChild.textContent = T.product;
      return;
    }
    activeProducts.forEach(function (p) {
      var key = p.model || p.id || '';
      var img = p.image || (p.images && p.images[0]) || '';
      var item = el('div', 'sl-ctx-item');
      if (img) {
        var im = el('img');
        im.src = imgPath(img);
        im.alt = '';
        item.appendChild(im);
      }
      var ct = el('div', 'ct');
      ct.appendChild(el('b', null, key));
      ct.appendChild(el('span', null, p.name || ''));
      item.appendChild(ct);
      var x = el('button', 'x', '×');
      x.type = 'button';
      x.setAttribute('aria-label', 'Remove ' + key);
      x.onclick = function () { removeProduct(key); };
      item.appendChild(x);
      els.ctx.appendChild(item);
    });
    if (activeProducts.length > 1) {
      var clr = el('button', 'sl-ctx-clear', T.clearAll);
      clr.type = 'button';
      clr.onclick = function () { setProducts([]); };
      els.ctx.appendChild(clr);
    }
    els.ctx.classList.add('on');
    els.prodBtn.lastChild.textContent = T.product + ' (' + activeProducts.length + ')';
  }

  function setProducts(list) {
    var out = [];
    var seen = {};
    (Array.isArray(list) ? list : []).forEach(function (p) {
      if (!p) return;
      var key = p.model || p.id || '';
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(p);
      if (out.length >= MAX_PRODUCTS) return;
    });
    activeProducts = out.slice(0, MAX_PRODUCTS);
    renderCtx();
    renderQuick();
  }

  function setProduct(p) { setProducts(p ? [p] : []); }

  function addProduct(p) {
    if (!p) return;
    var key = p.model || p.id || '';
    if (!key) return;
    var next = activeProducts.slice();
    var found = false;
    for (var i = 0; i < next.length; i++) {
      if ((next[i].model || next[i].id) === key) { next[i] = p; found = true; break; }
    }
    if (!found) next.push(p);
    setProducts(next);
  }

  function removeProduct(model) {
    setProducts(activeProducts.filter(function (p) {
      return (p.model || p.id) !== model;
    }));
  }

  function quickQuestions() {
    if (activeProducts.length === 1) {
      var m = activeProducts[0].model || activeProducts[0].id;
      return [
        'What is the MOQ for ' + m + '?',
        'What is the lead time for ' + m + '?',
        'Can you send the datasheet / IES for ' + m + '?',
        'Do you support OEM for ' + m + '?'
      ];
    }
    if (activeProducts.length > 1) {
      var a = activeProducts[0].model || activeProducts[0].id;
      var b = activeProducts[1].model || activeProducts[1].id;
      return [
        'What is the MOQ for ' + a + ' and ' + b + '?',
        'Please quote all ' + activeProducts.length + ' selected models.',
        'Can you send datasheets for these models?',
        'What is the lead time for these models?'
      ];
    }
    if (activeCategory) {
      return [
        'What is your MOQ for ' + activeCategory + '?',
        'What is the lead time?',
        'Which certifications do you have?',
        'Do you support OEM?'
      ];
    }
    return QUICK;
  }

  function renderQuick() {
    els.quick.innerHTML = '';
    quickQuestions().forEach(function (q) {
      var c = el('button', 'sl-chip', q);
      c.type = 'button';
      c.onclick = function () { ask(q); };
      els.quick.appendChild(c);
    });
    try {
      if (window.SLQuoteCart && window.SLQuoteCart.count()) {
        var n = window.SLQuoteCart.count();
        var b = el('button', 'sl-chip', '📋 ' + T.quoteList + ' (' + n + ')');
        b.type = 'button';
        b.onclick = function () { sendQuoteList(); };
        els.quick.appendChild(b);
      }
    } catch (e) { /* quote basket optional */ }
  }

  function sendQuoteList() {
    var cart = window.SLQuoteCart;
    if (!cart || !cart.count()) return;
    var items = cart.list();
    var lines = items.map(function (it) {
      return '- ' + (it.model || '') + (it.name ? ' (' + it.name + ')' : '') + ' × ' + (it.qty || 1);
    });
    var text = 'I would like a quotation for these models from my quote list:\n' + lines.join('\n') +
      '\nPlease confirm MOQ, EXW price and lead time.';
    loadCatalog().then(function (list) {
      var matched = [];
      items.forEach(function (it) {
        var hit = null;
        for (var i = 0; i < list.length; i++) {
          if (list[i].model === it.model || list[i].id === it.model) { hit = list[i]; break; }
        }
        matched.push(hit || { model: it.model || '', name: it.name || '', image: '', category: '' });
      });
      setProducts(matched);
      ask(text);
    });
  }

  function updatePickerCount() {
    var n = Object.keys(pickerSelected).length;
    els.pickerDone.textContent = T.done + (n ? ' (' + n + ')' : '');
  }

  function catLabel(key) {
    var c = (window.__SL_CHAT_CATEGORIES__ || {})[key];
    return (c && c.label) ? c.label : key;
  }

  /** Flattened subcategory options {id,label,category}, optionally for one category. */
  function subOptionsFor(cat) {
    var subs = window.__SL_CHAT_SUBCATEGORIES__ || {};
    if (cat) return subs[cat] || [];
    var seen = {}, out = [];
    for (var k in subs) {
      if (!Object.prototype.hasOwnProperty.call(subs, k)) continue;
      (subs[k] || []).forEach(function (s) {
        if (!s || !s.id || seen[s.id]) return;
        seen[s.id] = true;
        out.push({ id: s.id, label: s.label || s.id, category: k });
      });
    }
    return out;
  }

  function fillSelect(sel, items, value, allLabel) {
    sel.innerHTML = '';
    var all = el('option', null, allLabel);
    all.value = '';
    sel.appendChild(all);
    var found = false;
    items.forEach(function (it) {
      var o = el('option', null, it.label);
      o.value = it.id;
      if (it.id === value) found = true;
      sel.appendChild(o);
    });
    sel.value = found ? value : '';
    return found ? value : '';
  }

  function populatePickerFilters() {
    var list = window.__SL_CHAT_CATALOG__ || [];
    var catOrder = Object.keys(window.__SL_CHAT_CATEGORIES__ || {});
    var counts = {};
    list.forEach(function (p) {
      if (p.category) counts[p.category] = (counts[p.category] || 0) + 1;
    });
    var cats = catOrder.filter(function (k) { return counts[k]; });
    Object.keys(counts).forEach(function (k) {
      if (cats.indexOf(k) === -1) cats.push(k);
    });
    pickerCat = fillSelect(els.pickerCatSel, cats.map(function (k) {
      return { id: k, label: catLabel(k) + ' (' + counts[k] + ')' };
    }), pickerCat, T.allCat + ' (' + list.length + ')');

    var subs = subOptionsFor(pickerCat);
    pickerSub = fillSelect(els.pickerSubSel, subs.map(function (s) {
      return {
        id: s.id,
        label: s.label + (pickerCat ? '' : ' · ' + catLabel(s.category))
      };
    }), pickerSub, T.allSub);
  }

  function showPicker(v) {
    pickerOpen = !!v;
    els.picker.classList.toggle('on', pickerOpen);
    els.body.style.display = pickerOpen ? 'none' : '';
    els.quick.style.display = pickerOpen ? 'none' : '';
    if (!pickerOpen) return;
    pickerSelected = {};
    activeProducts.forEach(function (p) { pickerSelected[p.model || p.id] = p; });
    pickerCat = '';
    pickerSub = '';
    updatePickerCount();
    els.pickerInput.value = '';
    populatePickerFilters();
    renderPickerResults('');
    loadCatalog().then(function () {
      if (!pickerOpen) return;
      populatePickerFilters();
      renderPickerResults(els.pickerInput.value);
    });
    setTimeout(function () { els.pickerInput.focus(); }, 40);
  }

  function renderPickerResults(q) {
    var list = window.__SL_CHAT_CATALOG__ || [];
    q = String(q || '').trim().toLowerCase();
    var hits = [];
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (pickerCat && p.category !== pickerCat) continue;
      if (pickerSub && p.sub !== pickerSub) continue;
      if (q) {
        var hay = ((p.model || '') + ' ' + (p.name || '') + ' ' + (p.category || '') +
          ' ' + catLabel(p.category || '') + ' ' + (p.subLabel || '')).toLowerCase();
        if (hay.indexOf(q) === -1) continue;
      }
      hits.push(p);
    }
    var shown = Math.min(hits.length, 60);
    els.pickerCount.textContent = T.shown.replace('{n}', (hits.length === shown ? '' : shown + ' / ') + hits.length);
    els.pickerList.innerHTML = '';
    if (!shown) {
      els.pickerList.appendChild(el('div', 'sl-picker-empty',
        (q || pickerCat || pickerSub) ? T.noModel : 'Loading catalogue…'));
      return;
    }
    for (var j = 0; j < shown; j++) {
      (function (p) {
        var key = p.model || p.id || '';
        var isSel = !!pickerSelected[key];
        var row = el('div', 'sl-pitem' + (isSel ? ' sel' : ''));
        var img = p.image || (p.images && p.images[0]) || '';
        if (img) {
          var im = el('img');
          im.src = imgPath(img);
          im.alt = '';
          row.appendChild(im);
        }
        var info = el('div', 'pm');
        info.appendChild(el('b', null, p.model || p.id || ''));
        info.appendChild(el('span', null, p.name || ''));
        var tag = catLabel(p.category || '') + (p.subLabel ? ' · ' + p.subLabel : '');
        if (tag) info.appendChild(el('i', null, tag));
        row.appendChild(info);
        if (p.price != null && p.price !== '') row.appendChild(el('span', 'pp', '$' + p.price));
        row.appendChild(el('span', 'sl-pick-mark', isSel ? '✓' : '+'));
        // Toggle selection and keep the picker open so multiple models can be
        // added (or the current selection replaced via Clear) in one pass.
        row.onclick = function () {
          if (pickerSelected[key]) delete pickerSelected[key];
          else if (Object.keys(pickerSelected).length < MAX_PRODUCTS) pickerSelected[key] = p;
          updatePickerCount();
          renderPickerResults(els.pickerInput.value);
        };
        els.pickerList.appendChild(row);
      })(hits[j]);
    }
  }

  function detectProductContext() {
    var pid = window.__PRODUCT_ID__ || param('product') || param('sku') || param('model');
    if (!pid && /product/i.test(location.pathname)) pid = param('id');
    if (pid) {
      loadCatalog().then(function (list) {
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === pid || list[i].model === pid) { setProducts([list[i]]); return; }
        }
        // Product page but catalog not matched: still label the SKU.
        setProducts([{ id: pid, model: pid, name: 'Model on this page', image: '' }]);
      });
    }
    var cc = document.querySelector('[data-cc-cat],[data-cc-sub]');
    if (cc && !pid) {
      var cat = cc.getAttribute('data-cc-cat') || cc.getAttribute('data-cc-sub') || '';
      loadCatalog().then(function () {
        var labels = (window.__SL_CHAT_CATEGORIES__ || {});
        activeCategory = labels[cat] && labels[cat].label ? labels[cat].label : cat;
        renderQuick();
      });
    }
  }

  function ask(text, sku) {
    text = String(text || '').trim();
    var files = pendingFiles.slice();
    if ((!text && !files.length) || busy || uploading) return;

    var selected = activeProducts.slice();
    var msg = text || ('[Attached: ' + files.map(function (f) { return f.name; }).join(', ') + ']');
    // Snapshot products at send time so the message card stays accurate even
    // when the buyer switches to another model later in the conversation.
    var mine = push('me', msg, null, files, selected, new Date().toISOString());
    localPending.push({ text: msg, node: mine, pkey: prodKey(selected), files: files.length });
    els.input.value = '';
    pendingFiles = [];
    renderPendingFiles();
    setBusy(true);

    pendingWait = push('bot', online ? 'Sending…' : '…');

    var first = selected[0] || {};
    var prodSku = selected.length ? (first.model || first.id || '') : (sku || currentSku());

    startPolling();
    fetch(LIVE_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionId: getSessionId(), message: msg, lang: LANG,
        sku: prodSku,
        productName: first.name || '',
        productCategory: first.category || '',
        productImage: first.image || '',
        products: JSON.stringify(selected.map(function (p) {
          return {
            model: p.model || p.id || '', name: p.name || '',
            image: p.image || (p.images && p.images[0]) || '',
            category: p.category || ''
          };
        })),
        attachments: files.length ? JSON.stringify(files.map(function (f) {
          return { key: f.key, name: f.name, size: f.size, type: f.type };
        })) : '',
        pageUrl: location.href,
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

  function clampSize(w, h) {
    var vw = window.innerWidth || 1024;
    var vh = window.innerHeight || 768;
    var maxW = Math.min(920, Math.max(320, vw - 24));
    var maxH = Math.min(800, Math.max(360, vh - 100));
    return {
      w: Math.round(Math.min(Math.max(w, 320), maxW)),
      h: Math.round(Math.min(Math.max(h, 360), maxH))
    };
  }

  function applySize(w, h) {
    var s = clampSize(w, h);
    customSize = s;
    els.panel.style.width = s.w + 'px';
    els.panel.style.height = s.h + 'px';
  }

  function startResize(e) {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    var rect = els.panel.getBoundingClientRect
      ? els.panel.getBoundingClientRect()
      : { width: els.panel.offsetWidth || 360, height: els.panel.offsetHeight || 480 };
    resizing = {
      x: e.clientX, y: e.clientY,
      w: rect.width || 360, h: rect.height || 480
    };
    document.addEventListener('pointermove', onResize, true);
    document.addEventListener('pointerup', endResize, true);
    document.addEventListener('pointercancel', endResize, true);
  }

  function onResize(e) {
    if (!resizing) return;
    e.preventDefault();
    // Panel is anchored bottom-right: dragging the top-left handle left/up grows it.
    applySize(resizing.w + (resizing.x - e.clientX), resizing.h + (resizing.y - e.clientY));
  }

  function endResize() {
    if (!resizing) return;
    resizing = null;
    document.removeEventListener('pointermove', onResize, true);
    document.removeEventListener('pointerup', endResize, true);
    document.removeEventListener('pointercancel', endResize, true);
    if (customSize) {
      try { localStorage.setItem(SIZE_KEY, JSON.stringify(customSize)); } catch (e) {}
    }
  }

  function setExpanded(v) {
    expanded = !!v;
    customSize = null;
    els.panel.style.width = '';
    els.panel.style.height = '';
    try {
      localStorage.removeItem(SIZE_KEY);
      localStorage.setItem(EXPAND_KEY, expanded ? '1' : '0');
    } catch (e) {}
    els.panel.classList.toggle('expanded', expanded);
    els.expand.innerHTML = expanded ? SVG_COLLAPSE : SVG_EXPAND;
    els.expand.setAttribute('aria-label', expanded ? 'Shrink chat window' : 'Enlarge chat window');
    els.expand.title = expanded ? 'Shrink' : 'Enlarge';
  }

  function showPanel(v) {
    if (open === v) return;
    open = v;
    if (open) lastOpenAt = Date.now();
    els.panel.classList.toggle('on', open);
    els.btn.innerHTML = open ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' : SVG_CHAT;
    els.btn.appendChild(els.badge);
    els.label.classList.toggle('off', open);
    if (open) {
      unread = 0;
      els.badge.className = 'sl-asst-dot';
      if (originalTitle) { document.title = originalTitle; originalTitle = ''; }
      refreshPresence();
      startPolling();
      setTimeout(function () { els.input.focus(); }, 60);
    }
  }

  function toggle() { showPanel(!open); }

  // Return to a backgrounded tab: catch up immediately instead of waiting for
  // the next poll tick.
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && pollTimer) poll();
  });

  function openChat(prefill) {
    showPanel(true);
    if (prefill) {
      els.input.value = String(prefill).slice(0, 400);
      setTimeout(function () { els.input.focus(); }, 80);
    }
  }

  /** Auto-inject entry points shared by every page. */
  function installEntries() {
    // Single delegated handler for every [data-chat-open] trigger, including
    // the ones injected below — none of them should ever be a dead button.
    document.addEventListener('click', function (e) {
      var trigger = e.target && e.target.closest ? e.target.closest('[data-chat-open]') : null;
      if (!trigger) return;
      e.preventDefault();
      openChat(trigger.getAttribute('data-chat-prefill') || '');
    }, false);

    // 1) Header: "Live Chat" button next to "Get a Quote" (top bar stays a
    //    clean 3-column contact strip: Mobile / E-mail / WhatsApp).
    var headerRight = document.querySelector('.header-right');
    if (headerRight && !headerRight.querySelector('.sl-entry-header')) {
      var headerBtn = el('button', 'sl-entry sl-entry-header');
      headerBtn.type = 'button';
      headerBtn.setAttribute('data-chat-open', '');
      headerBtn.innerHTML = SVG_CHAT;
      headerBtn.appendChild(el('span', 'sl-entry-led'));
      headerBtn.appendChild(el('span', null, T.chat));
      var quote = headerRight.querySelector('.btn-primary');
      if (quote && quote.parentNode) quote.parentNode.insertBefore(headerBtn, quote);
      else headerRight.appendChild(headerBtn);
      entryLeds.push(headerBtn.querySelector('.sl-entry-led'));
    }

    // 2) Mobile sticky bar: Chat / WhatsApp / Quote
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
      bChat.setAttribute('data-chat-open', '');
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

    // 3) Clicking anywhere outside the chat window collapses it.
    //    Capture phase records the true origin before bubble handlers can
    //    detach e.target (e.g. selecting a model re-renders the picker list),
    //    which previously caused the panel to collapse mid-selection.
    function isWidgetClick(t) {
      return !!(t && t.closest && (t.closest('.sl-asst') || t.closest('[data-chat-open]') ||
        t.closest('.sl-lightbox')));
    }
    // Fullscreen button for video attachments: the native control-bar button is
    // hidden or unreachable in several browsers/widths, so expose our own.
    document.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest && e.target.closest('.sl-vid-fs');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      var wrap = btn.closest('.sl-vidwrap');
      var v = wrap && wrap.querySelector('video');
      if (!v) return;
      try {
        if (document.fullscreenElement || document.webkitFullscreenElement) {
          var exit = document.exitFullscreen || document.webkitExitFullscreen;
          if (exit) exit.call(document);
          return;
        }
        var req = v.requestFullscreen || v.webkitRequestFullscreen || v.msRequestFullscreen;
        if (req) {
          var pr = req.call(v);
          if (pr && pr.catch) pr.catch(function () {});
        } else if (v.webkitEnterFullscreen) {
          v.webkitEnterFullscreen();
        }
        try { v.play(); } catch (err) {}
      } catch (err) {}
    }, true);
    // Full-screen image viewer: opens in place instead of a new browser tab.
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest && e.target.closest('.sl-zoom');
      if (!a) return;
      e.preventDefault();
      var img = a.querySelector('img');
      var ov = document.createElement('div');
      ov.className = 'sl-lightbox';
      ov.setAttribute('role', 'dialog');
      ov.innerHTML = '<img src="' + escHtml(a.getAttribute('href') || '') + '" alt="' +
        escHtml((img && img.alt) || '') + '" />';
      ov.addEventListener('click', function () {
        if (ov.parentNode) ov.parentNode.removeChild(ov);
      });
      document.addEventListener('keydown', function onKey(ev) {
        if (ev.key === 'Escape' && ov.parentNode) {
          ov.parentNode.removeChild(ov);
          document.removeEventListener('keydown', onKey);
        }
      });
      document.body.appendChild(ov);
    }, true);
    document.addEventListener('click', function (e) {
      if (insideClicks && isWidgetClick(e.target)) insideClicks.add(e);
      e.__slInside = isWidgetClick(e.target);
    }, true);
    document.addEventListener('click', function (e) {
      if (!open || Date.now() - lastOpenAt < 300) return;
      if (e.__slInside || (insideClicks && insideClicks.has(e))) return;
      var path = e.composedPath ? e.composedPath() : [];
      for (var i = 0; i < path.length; i++) {
        if (isWidgetClick(path[i])) return;
      }
      if (isWidgetClick(e.target)) return;
      showPanel(false);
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
    var grip = el('div', 'sl-asst-resize');
    grip.title = 'Drag to resize';
    grip.setAttribute('aria-label', 'Drag to resize chat window');
    grip.onpointerdown = startResize;
    panel.appendChild(grip);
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

    // Multi-model context chips (auto-detected or picked by the buyer)
    var ctx = el('div', 'sl-asst-ctx');

    // Toolbar: attach file / paste screenshot / select one or more models
    var tools = el('div', 'sl-asst-tools');
    var fileInput = el('input', 'sl-file-input');
    fileInput.type = 'file';
    fileInput.multiple = true;
    fileInput.setAttribute('accept', 'image/*,.pdf,.ies,.dwg,.dxf,.skp,.rvt,.zip,.rar,.7z,.xlsx,.xls,.csv,.ods,.doc,.docx,.odt,.ppt,.pptx,.txt,.rtf');
    fileInput.onchange = function () {
      addFiles(fileInput.files);
      fileInput.value = '';
    };
    var attachBtn = el('button', 'sl-tool-btn');
    attachBtn.type = 'button';
    attachBtn.innerHTML = SVG_CLIP + '<span>' + T.attach.split(' / ')[0] + '</span>';
    attachBtn.title = T.attach;
    attachBtn.onclick = function () { fileInput.click(); };
    var prodBtn = el('button', 'sl-tool-btn');
    prodBtn.type = 'button';
    prodBtn.innerHTML = SVG_BOX;
    prodBtn.appendChild(el('span', null, T.product));
    prodBtn.title = T.product;
    prodBtn.onclick = function () { showPicker(!pickerOpen); };
    tools.appendChild(attachBtn);
    tools.appendChild(prodBtn);
    tools.appendChild(fileInput);

    var files = el('div', 'sl-asst-files');

    // Model picker (uses the same 741-SKU catalog as the site)
    var picker = el('div', 'sl-picker');
    var pickerHead = el('div', 'sl-picker-head');
    var pickerInput = el('input');
    pickerInput.type = 'search';
    pickerInput.placeholder = T.searchModel;
    pickerInput.setAttribute('aria-label', T.searchModel);
    var pickerClear = el('button', null, T.clear);
    pickerClear.type = 'button';
    pickerClear.setAttribute('aria-label', 'Clear selected models');
    pickerClear.onclick = function () {
      pickerSelected = {};
      updatePickerCount();
      renderPickerResults(pickerInput.value);
    };
    var pickerDone = el('button', 'sl-picker-done', T.done);
    pickerDone.type = 'button';
    pickerDone.onclick = function () {
      var list = [];
      for (var k in pickerSelected) {
        if (Object.prototype.hasOwnProperty.call(pickerSelected, k)) list.push(pickerSelected[k]);
      }
      setProducts(list);
      showPicker(false);
      els.input.focus();
    };
    pickerHead.appendChild(pickerInput);
    pickerHead.appendChild(pickerClear);
    pickerHead.appendChild(pickerDone);
    var pickerFilters = el('div', 'sl-picker-filters');
    var pickerCatSel = el('select');
    pickerCatSel.setAttribute('aria-label', T.allCat);
    var pickerSubSel = el('select');
    pickerSubSel.setAttribute('aria-label', T.allSub);
    var pickerCount = el('span', 'sl-picker-count');
    pickerFilters.appendChild(pickerCatSel);
    pickerFilters.appendChild(pickerSubSel);
    pickerFilters.appendChild(pickerCount);
    var pickerList = el('div', 'sl-picker-list');
    picker.appendChild(pickerHead);
    picker.appendChild(pickerFilters);
    picker.appendChild(pickerList);
    pickerInput.oninput = function () { renderPickerResults(pickerInput.value); };
    pickerCatSel.onchange = function () {
      pickerCat = this.value;
      pickerSub = '';
      populatePickerFilters();
      renderPickerResults(pickerInput.value);
    };
    pickerSubSel.onchange = function () {
      pickerSub = this.value;
      // Selecting a subcategory from "All categories" narrows the category too,
      // so the two dropdowns always describe a consistent filter.
      if (pickerSub && !pickerCat) {
        var subs = subOptionsFor('');
        for (var i = 0; i < subs.length; i++) {
          if (subs[i].id === pickerSub) { pickerCat = subs[i].category || ''; break; }
        }
        populatePickerFilters();
      }
      renderPickerResults(pickerInput.value);
    };

    var row = el('div', 'sl-asst-row');
    var input = el('textarea', 'sl-asst-input');
    input.rows = 2;
    input.placeholder = T.offlinePlaceholder;
    input.setAttribute('aria-label', 'Your question');
    input.title = T.enterHint;
    var send = el('button', 'sl-send', 'Send');
    send.type = 'button';
    row.appendChild(input);
    row.appendChild(send);

    foot.appendChild(ctx);
    foot.appendChild(tools);
    foot.appendChild(files);
    foot.appendChild(row);

    panel.appendChild(head);
    panel.appendChild(body);
    panel.appendChild(picker);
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
      label: label, led: led, statusText: statusText, badge: badge, expand: expand,
      quick: quick, ctx: ctx, files: files, fileInput: fileInput,
      prodBtn: prodBtn, picker: picker, pickerInput: pickerInput,
      pickerList: pickerList, pickerDone: pickerDone,
      pickerCatSel: pickerCatSel, pickerSubSel: pickerSubSel, pickerCount: pickerCount
    };
    expanded = rememberedExpand;
    try {
      var saved = JSON.parse(localStorage.getItem(SIZE_KEY) || 'null');
      if (saved && Number(saved.w) > 0 && Number(saved.h) > 0) {
        applySize(Number(saved.w), Number(saved.h));
      }
    } catch (e) {}

    renderCtx();
    renderQuick();
    send.onclick = function () { ask(input.value); };
    input.onkeydown = function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input.value); }
    };
    input.addEventListener('paste', function (e) {
      var f = e.clipboardData && e.clipboardData.files;
      if (f && f.length) { e.preventDefault(); addFiles(f); }
    });

    installEntries();
    refreshPresence();
    detectProductContext();
  }

  window.RiGeBaChat = {
    open: openChat,
    ask: ask,
    selectProduct: setProduct,
    addProduct: addProduct,
    removeProduct: removeProduct,
    setProducts: setProducts,
    addFiles: addFiles,
    getStatus: function () {
      return {
        online: online, handledBy: handledBy, sessionId: sessionId,
        product: activeProducts[0] ? (activeProducts[0].model || activeProducts[0].id) : '',
        products: activeProducts.map(function (p) { return p.model || p.id || ''; }),
        attachments: pendingFiles.length
      };
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build);
  } else {
    build();
  }
})();
