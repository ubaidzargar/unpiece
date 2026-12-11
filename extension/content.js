/*
 * Unpiece content script: catches a message before it is sent, asks the core
 * to analyse it, shows the decision panel, and restores real values in replies.
 * SPDX-License-Identifier: Apache-2.0
 */
(() => {
  'use strict';
  const U = globalThis.Unpiece;
  if (!U || globalThis.__unpieceLoaded) return;
  globalThis.__unpieceLoaded = true;

  const SITE = location.hostname.replace(/^www\./, '');
  const ADAPTER = (globalThis.UNPIECE_ADAPTERS || []).find(a => SITE === a.match || SITE.endsWith('.' + a.match) || SITE.endsWith(a.match)) || {};
  const LABELS = Object.fromEntries(U.quasiRules.map(q => [q.id, q.label]));

  let settings = { enabled: true, restore: true, highlight: true, off: [] };
  let footprint = { categories: {} };        // cached so the send can be held synchronously
  let tabMap = {};                            // label -> real value for this site; stored values are loaded from the locked vault
  let vaultLocked = false;
  let approvedText = null;                    // exact text the user already approved
  let lastEditor = null;
  const sentProtected = [];                   // texts we sent with labels; never restore inside these
  let panelOpen = false;

  // ---------------------------------------------------------------- messaging
  function bg(msg) {
    return new Promise(resolve => {
      try { chrome.runtime.sendMessage(msg, r => { void chrome.runtime.lastError; resolve(r); }); }
      catch (e) { resolve(null); }
    });
  }
  async function refreshFootprint() {
    const r = await bg({ type: 'getFootprint', site: SITE });
    if (r && r.categories) footprint = r;
  }
  chrome.storage.local.get(['enabled', 'restore', 'highlight', 'off'], s => {
    if (typeof s.enabled === 'boolean') settings.enabled = s.enabled;
    if (typeof s.restore === 'boolean') settings.restore = s.restore;
    if (typeof s.highlight === 'boolean') settings.highlight = s.highlight;
    if (Array.isArray(s.off)) { settings.off = s.off; U.configure({ off: s.off }); }
  });
  chrome.storage.onChanged.addListener(ch => {
    if (ch.enabled) settings.enabled = ch.enabled.newValue;
    if (ch.restore) settings.restore = ch.restore.newValue;
    if (ch.highlight) { settings.highlight = ch.highlight.newValue; if (!settings.highlight) clearMarks(); }
    if (ch.off) { settings.off = ch.off.newValue || []; U.configure({ off: settings.off }); if (lastEditor) scheduleMarks(lastEditor); }
  });
  refreshFootprint();
  const sessionOnly = {};                     // never-keep values (CVV, OTP…): this tab only, never stored
  async function loadValues() {
    const r = await bg({ type: 'getValues', site: SITE });
    if (!r) return;
    vaultLocked = !!r.locked;
    // Stored values plus this tab's never-keep values. Forgetting in the popup removes stored ones here too.
    tabMap = Object.assign({}, r.map || {}, sessionOnly);
    if (Object.keys(tabMap).length) setTimeout(restoreNow, 300);
  }
  loadValues();
  chrome.storage.onChanged.addListener((ch, area) => {
    if ((area === 'local' && (ch.values || ch.valuesKey)) || (area === 'session' && ch.dk)) loadValues();
  });
  // Tell the toolbar icon we are active on this tab, and say so once on screen.
  bg({ type: 'active' });
  const hello = () => setTimeout(() => toast('Unpiece is protecting this chat.'), 1200);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hello); else hello();

  // ------------------------------------------------------------------ editors
  function isEditor(el) {
    return el && el.nodeType === 1 && (el.tagName === 'TEXTAREA' ||
      (el.isContentEditable && !el.closest('#unpiece-root')));
  }
  function editorFrom(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.tagName === 'TEXTAREA') return el;
    const ce = el.closest('[contenteditable="true"], [contenteditable=""]');
    return ce && isEditor(ce) ? ce : null;
  }
  function findEditor() {
    if (lastEditor && document.contains(lastEditor)) return lastEditor;
    if (ADAPTER.input) {
      for (const el of document.querySelectorAll(ADAPTER.input)) if (isEditor(el)) return el;
    }
    return null;
  }
  function readText(el) { return el.tagName === 'TEXTAREA' ? el.value : el.innerText; }
  function writeText(el, text) {
    el.focus();
    if (el.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges(); sel.addRange(range);
    const ok = document.execCommand('insertText', false, text);
    if (!ok || el.innerText.trim() !== text.trim()) {
      el.textContent = text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }
  }
  function findSendButton() {
    const sels = [ADAPTER.send, 'button[data-testid="send-button"]', 'button[aria-label*="Send" i]', 'button[type="submit"]'].filter(Boolean);
    for (const s of sels) {
      for (const b of document.querySelectorAll(s)) if (!b.closest('#unpiece-root')) return b;
    }
    return null;
  }
  function isSendButton(el) {
    const b = el && el.closest && el.closest('button, [role="button"]');
    if (!b || b.closest('#unpiece-root')) return null;
    if (ADAPTER.send && b.matches(ADAPTER.send)) return b;
    const label = (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('data-testid') || '');
    return /send|submit/i.test(label) ? b : null;
  }

  window.addEventListener('focusin', e => { const ed = editorFrom(e.target); if (ed) lastEditor = ed; }, true);

  // ------------------------------------------------------------- interception
  function shouldHold(editor) {
    if (!settings.enabled || !editor) return null;
    const text = readText(editor).trim();
    if (!text) return null;
    if (approvedText !== null && text === approvedText) { approvedText = null; return null; }
    const result = U.analyze(text, { footprint });
    if (!result.needsReview) {
      // Nothing sensitive: let it go, but remember any harmless pieces for Mosaic Guard.
      recordSent(result, 'sent', true);
      return null;
    }
    return { text, result };
  }

  window.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.altKey) return;
    if (panelOpen) { if (editorFrom(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); } return; }
    const editor = editorFrom(e.target);
    if (!editor) return;
    const hold = shouldHold(editor);
    if (!hold) return;
    e.preventDefault(); e.stopImmediatePropagation();
    openPanel(hold, editor);
  }, true);

  ['pointerdown', 'mousedown', 'click'].forEach(type => window.addEventListener(type, e => {
    const btn = isSendButton(e.target);
    if (!btn) return;
    if (panelOpen || btn.__unpieceHeld) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (type === 'click') btn.__unpieceHeld = false;
      return;
    }
    // Decide on pointerdown so the site never sees the click if we hold it.
    // A click with detail 0 is a keyboard-activated button (no pointerdown).
    // Our own programmatic clicks are untrusted and pass straight through.
    const decide = type === 'pointerdown' || (type === 'click' && e.isTrusted && e.detail === 0);
    if (!decide) return;
    const editor = findEditor();
    const hold = shouldHold(editor);
    if (hold) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (type !== 'click') btn.__unpieceHeld = true;
      openPanel(hold, editor);
    }
  }, true));

  function recordSent(result, action, quasiOnly, generalised) {
    const cats = result.quasi.map(q => q.category).filter(c => !(generalised || []).includes(c));
    const types = quasiOnly ? [] : result.findings.map(f => f.type);
    if (!cats.length && !types.length && action === 'sent') return;
    const labels = quasiOnly ? [] : [...new Set(result.findings.map(f => f.label))];
    bg({ type: 'record', site: SITE, categories: [...new Set(cats)], types: [...new Set(types)], labels, action })
      .then(refreshFootprint);
  }

  function send(editor, text) {
    approvedText = text.trim();
    if (/\[[A-Z0-9_]+_\d+\]/.test(approvedText)) { sentProtected.push(approvedText); if (sentProtected.length > 50) sentProtected.shift(); }
    const stillThere = () => approvedText !== null && document.contains(editor) && readText(editor).trim() === approvedText;
    const tryClick = () => { const btn = findSendButton(); if (btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true') { btn.click(); return true; } return false; };
    const pressEnter = () => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    };
    // Sites update their send button a moment after the text changes, so try a few times.
    setTimeout(() => { if (!tryClick()) pressEnter(); }, 150);
    setTimeout(() => { if (stillThere() && !tryClick()) pressEnter(); }, 600);
    setTimeout(() => { if (stillThere()) tryClick(); }, 1100);
    setTimeout(() => { if (stillThere()) toast('Protected. Press Enter to send.'); }, 1700);
  }


  // -------------------------------------------------------- live highlights
  // While you type, private details get a pink underline drawn ON TOP of the chat box (never inside it,
  // so the site's editor is not disturbed), and a small tag in the box's corner counts them.
  let markHost, markRoot, markTimer = 0, markEditor = null, markFindings = [];
  function ensureMarks() {
    if (markHost && document.contains(markHost)) return;
    markHost = document.createElement('div');
    markHost.id = 'unpiece-marks';
    markHost.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;';
    markRoot = markHost.attachShadow({ mode: 'open' });
    (document.body || document.documentElement).appendChild(markHost);
  }
  function clearMarks() { markFindings = []; if (markRoot) markRoot.replaceChildren(); }
  function scheduleMarks(editor) {
    markEditor = editor;
    clearTimeout(markTimer);
    markTimer = setTimeout(() => {
      if (!settings.enabled || !settings.highlight || panelOpen || !markEditor || !document.contains(markEditor)) { clearMarks(); return; }
      const text = readText(markEditor);
      markText = text; markFindings = text.trim() ? U.detect(text) : [];
      drawMarks();
    }, 250);
  }
  // Screen boxes covering text[start, end) inside a contenteditable editor.
  function editableRects(el, text, f) {
    const nodes = [], walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let full = '', n;
    while ((n = walker.nextNode())) { nodes.push({ node: n, at: full.length }); full += n.data; }
    const norm = s => s.replace(/ /g, ' ');
    const flat = norm(full), value = norm(f.value);
    let k = 0, i = -1;                                    // which occurrence of this value is it?
    for (let p = norm(text).indexOf(value); p !== -1 && p < f.start; p = norm(text).indexOf(value, p + 1)) k++;
    for (let c = 0; c <= k; c++) { i = flat.indexOf(value, i + 1); if (i === -1) return []; }
    const pos = g => { for (let j = nodes.length - 1; j >= 0; j--) if (g >= nodes[j].at) return { node: nodes[j].node, off: g - nodes[j].at }; return null; };
    const a = pos(i), b = pos(i + value.length);
    if (!a || !b) return [];
    const r = document.createRange();
    try { r.setStart(a.node, Math.min(a.off, a.node.length)); r.setEnd(b.node, Math.min(b.off, b.node.length)); } catch (e) { return []; }
    return Array.from(r.getClientRects());
  }
  // Same for a plain textarea, using a hidden copy laid out exactly like it.
  function textareaRects(el, text, f) {
    const cs = getComputedStyle(el), m = document.createElement('div');
    for (const p of ['font', 'letterSpacing', 'wordSpacing', 'lineHeight', 'textTransform', 'textIndent', 'paddingTop', 'paddingRight',
      'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'boxSizing', 'tabSize']) m.style[p] = cs[p];
    const box = el.getBoundingClientRect();
    Object.assign(m.style, { position: 'fixed', left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', visibility: 'hidden',
      whiteSpace: 'pre-wrap', overflowWrap: 'break-word', wordBreak: cs.wordBreak, borderStyle: 'solid', overflow: 'hidden', height: 'auto' });
    m.append(text.slice(0, f.start));
    const span = document.createElement('span'); span.textContent = text.slice(f.start, f.end); m.append(span);
    document.body.appendChild(m);
    const rects = Array.from(span.getClientRects()).map(r => new DOMRect(r.left - el.scrollLeft, r.top - el.scrollTop, r.width, r.height));
    m.remove();
    return rects;
  }
  let markText = '';
  function drawMarks() {
    if (!markEditor || !document.contains(markEditor) || panelOpen) { clearMarks(); return; }
    const ed = markEditor, text = readText(ed);
    if (text !== markText) { markText = text; markFindings = text.trim() ? U.detect(text) : []; }   // box changed (e.g. emptied after send)
    if (!markFindings.length) { clearMarks(); return; }
    ensureMarks();
    const clip = ed.getBoundingClientRect();
    const out = [];
    for (const f of markFindings) {
      const rects = ed.tagName === 'TEXTAREA' ? textareaRects(ed, text, f) : editableRects(ed, text, f);
      const strong = f.level !== 'maybe';
      for (const r of rects) {
        if (r.width < 2 || r.bottom < clip.top || r.top > clip.bottom || r.right < clip.left || r.left > clip.right) continue;
        out.push(`<div class="mk${strong ? '' : ' soft'}" style="left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px"></div>`);
      }
    }
    const strongCount = markFindings.filter(f => f.level !== 'maybe').length;
    const tag = strongCount ? `${strongCount} private detail${strongCount > 1 ? 's' : ''}` : 'maybe private';
    const tagTop = Math.max(4, clip.top - 26), tagRight = Math.max(4, window.innerWidth - clip.right);
    setHTML(markRoot, `<style>
      .mk{position:fixed;background:rgba(214,18,126,.13);border-bottom:2px solid #d6127e;border-radius:3px}
      .mk.soft{background:rgba(214,18,126,.05);border-bottom:2px dotted #d6127e}
      .tag{position:fixed;font:600 12px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#fff;background:#d6127e;border-radius:99px;padding:3px 10px;box-shadow:0 2px 8px rgba(0,0,0,.2)}
      .tag.soft{background:#13242e}
    </style>${out.join('')}<div class="tag${strongCount ? '' : ' soft'}" style="top:${tagTop}px;right:${tagRight}px">\u{1F6E1} ${tag}</div>`);
  }
  let markFrame = 0;
  const redrawSoon = () => { if (!markFindings.length || markFrame) return; markFrame = requestAnimationFrame(() => { markFrame = 0; drawMarks(); }); };
  document.addEventListener('input', e => { const ed = editorFrom(e.target); if (ed) { lastEditor = ed; scheduleMarks(ed); } }, true);
  document.addEventListener('focusin', e => { const ed = editorFrom(e.target); if (ed) scheduleMarks(ed); }, true);
  window.addEventListener('scroll', redrawSoon, true);
  window.addEventListener('resize', redrawSoon);
  setInterval(() => { if (markFindings.length) drawMarks(); }, 1000);   // follows layout changes and an emptied box

  // -------------------------------------------------------------------- panel
  let host, shadow;
  function ensureRoot() {
    if (host && document.contains(host)) return;
    host = document.createElement('div');
    host.id = 'unpiece-root';
    host.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;';
    shadow = host.attachShadow({ mode: 'open' });
    setHTML(shadow, `<style>
      :host{all:initial}
      .card{font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#13242e;background:#fbfbf2;border:2px solid #d6127e;border-radius:16px;width:min(380px,calc(100vw - 32px));box-shadow:0 12px 40px rgba(0,0,0,.25);padding:16px 16px 14px;max-height:80vh;overflow:auto}
      h2{font-size:16px;margin:0 0 4px;color:#a00d5e}
      p{margin:6px 0}
      .sub{color:#4b5d66;font-size:13px}
      ul{margin:8px 0;padding:0;list-style:none}
      li{display:flex;justify-content:space-between;gap:10px;padding:6px 8px;border-radius:8px;background:#fff;border:1px solid #e3e1d3;margin-bottom:6px}
      li b{font-weight:600}
      .v{font-family:ui-monospace,Menlo,monospace;color:#4b5d66;white-space:nowrap}
      .mosaic{background:#fff0f7;border:1px solid #f2b8d6;border-radius:10px;padding:8px 10px;margin:8px 0}
      .chips span{display:inline-block;background:#bfe3ee;border-radius:99px;padding:1px 8px;margin:2px 4px 2px 0;font-size:12px}
      .chips span.new{background:#d6127e;color:#fff}
      .preview{font-family:ui-monospace,Menlo,monospace;font-size:12px;background:#fff;border:1px dashed #b9b7a8;border-radius:8px;padding:8px;white-space:pre-wrap;word-break:break-word;max-height:120px;overflow:auto}
      .row{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
      button{font:600 14px system-ui,sans-serif;border-radius:99px;padding:9px 14px;cursor:pointer;border:2px solid #13242e;background:#fff;color:#13242e}
      button.primary{background:#d6127e;border-color:#d6127e;color:#fff}
      button.warn{border-color:#a00d5e;color:#a00d5e}
      button:focus-visible{outline:3px solid #13242e;outline-offset:2px}
      .toast{font:600 14px system-ui,sans-serif;background:#13242e;color:#fff;border-radius:12px;padding:10px 14px;box-shadow:0 8px 24px rgba(0,0,0,.3)}
      .foot{font-size:11px;color:#6b7c84;margin-top:10px}
      .lv{font-weight:500;font-size:11px;color:#4b5d66;background:#eceade;border-radius:99px;padding:1px 6px;margin-left:4px}
    </style><div id="slot"></div>`);
    (document.body || document.documentElement).appendChild(host);
  }

  function mask(v) {
    const s = String(v);
    if (s.length <= 6) return '•'.repeat(s.length);
    return s.slice(0, 2) + '•'.repeat(Math.max(3, s.length - 6)) + s.slice(-4);
  }
  // Sure matches show plainly; guesses say so.
  function levelTag(f) {
    return f.level === 'likely' ? ' <span class="lv">looks like</span>' : f.level === 'maybe' ? ' <span class="lv">maybe</span>' : '';
  }
  // Builds markup without innerHTML (every value inside is escaped with esc()).
  function setHTML(el, html) { const d = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html'); el.replaceChildren(...d.body.childNodes); }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  function openPanel(hold, editor) {
    ensureRoot();
    panelOpen = true; clearMarks();
    const { text, result } = hold;
    const { findings, quasi, mosaic } = result;
    const critical = findings.some(f => f.severity === 'critical');
    const genCats = mosaic.crosses || mosaic.atRisk ? mosaic.newCategories : [];
    const preview = () => {
      const red = U.redact(text, findings, Object.assign({}, tabMap)).text;
      return genCats.length ? U.generalise(red, U.detectQuasi(red), genCats) : red;
    };
    const onlyMaybe = findings.length && findings.every(f => f.level === 'maybe');
    const title = critical ? 'Unpiece paused this message' : onlyMaybe ? 'Is this private?' : findings.length ? 'Personal details found' : 'This would complete your profile';
    const known = mosaic.knownCategories.map(c => `<span>${esc(LABELS[c] || c)}</span>`).join('');
    const added = mosaic.newCategories.map(c => `<span class="new">${esc(LABELS[c] || c)}</span>`).join('');
    const slot = shadow.getElementById('slot');
    setHTML(slot, `<div class="card" role="dialog" aria-label="Unpiece">
      <h2>${title}</h2>
      ${findings.length ? `<p class="sub">Found before sending to ${esc(ADAPTER.name || SITE)}:</p>
      <ul>${findings.map(f => `<li><b>${esc(f.label)}${levelTag(f)}</b><span class="v">${esc(mask(f.value))}</span></li>`).join('')}</ul>` : ''}
      ${mosaic.atRisk && mosaic.newCategories.length ? `<div class="mosaic"><b>Mosaic Guard:</b> ${esc(ADAPTER.name || SITE)} already knows
        <div class="chips">${known || '<span>nothing yet</span>'}${added}</div>
        Together these could identify you (score ${mosaic.before.toFixed(2)} → ${mosaic.after.toFixed(2)}).</div>` : ''}
      <p class="sub">What the AI would receive if you protect it:</p>
      <div class="preview">${esc(preview())}</div>
      <div class="row">
        <button class="primary" data-a="protect">${genCats.length && !findings.length ? 'Use vaguer wording & send' : 'Protect & send'}</button>
        <button data-a="block">Don't send</button>
        <button class="warn" data-a="anyway">Send anyway</button>
      </div>
      <p class="foot">Checked on your device. Nothing was uploaded.</p>
    </div>`);
    let confirmAnyway = false;
    const close = () => { setHTML(slot, ''); panelOpen = false; if (lastEditor) scheduleMarks(lastEditor); };
    slot.querySelector('[data-a="protect"]').focus();
    slot.querySelector('.row').addEventListener('click', ev => {
      const a = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-a');
      if (!a) return;
      if (a === 'protect') {
        const before = new Set(Object.keys(tabMap));
        const red = U.redact(text, findings, tabMap);
        tabMap = red.map;
        rememberNew(before);
        const out = genCats.length ? U.generalise(red.text, U.detectQuasi(red.text), genCats) : red.text;
        close();
        writeText(editor, out);
        recordSent(result, findings.length ? 'redacted' : 'generalised', true, genCats);
        send(editor, out);
      } else if (a === 'block') {
        close();
        bg({ type: 'record', site: SITE, categories: [], types: findings.map(f => f.type), action: 'blocked' });
        editor.focus();
      } else if (a === 'anyway') {
        if (critical && !confirmAnyway) {
          confirmAnyway = true;
          ev.target.textContent = 'Click again: send real values';
          return;
        }
        close();
        recordSent(result, 'allowed', false);
        send(editor, text);
      }
    });
    shadow.addEventListener('keydown', ev => { if (ev.key === 'Escape') { close(); editor.focus(); } }, { once: true });
  }

  // Keep new label -> value pairs: stored in the vault, or this tab only for never-keep kinds.
  function rememberNew(before) {
    const fresh = {};
    for (const [label, value] of Object.entries(tabMap)) {
      if (before.has(label)) continue;
      const tag = (/^\[([A-Z0-9_]+?)_\d+\]$/.exec(label) || [])[1] || '';
      if (!U.neverKeep.map(t => t.toUpperCase()).includes(tag)) fresh[label] = value;
      else sessionOnly[label] = value;
    }
    if (Object.keys(fresh).length) bg({ type: 'saveValues', site: SITE, entries: fresh });
  }

  let toastTimer;
  function toast(msg, ms) {
    ensureRoot();
    const slot = shadow.getElementById('slot');
    if (panelOpen) return;
    setHTML(slot, `<div class="toast" role="status">${esc(msg)}</div>`);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { if (!panelOpen) setHTML(slot, ''); }, ms || 3500);
  }

  // ------------------------------------------------------------------ restore
  // Replies arrive word by word, so watch the page and swap labels back to
  // real values in text nodes outside the message box.
  // Note: restored values are visible to the page's own scripts. See SECURITY.md.
  let pending = false;
  function restoreNow() {
    pending = false;
    if (!settings.restore || !Object.keys(tabMap).length || !document.body) return;
    const roots = ADAPTER.replies ? document.querySelectorAll(ADAPTER.replies) : [document.body];
    let n = 0;
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: node => {
          const p = node.parentElement;
          if (!p || p.closest('#unpiece-root, textarea, [contenteditable="true"], script, style')) return NodeFilter.FILTER_REJECT;
          // Keep labels in the user's own sent messages, so they can see exactly what the AI received.
          if (ADAPTER.userMsg && p.closest(ADAPTER.userMsg)) return NodeFilter.FILTER_REJECT;
          // Sites may draw the user's message before marking it as theirs, so also skip
          // any text that is most of a message we just sent.
          const v = node.nodeValue.replace(/\s+/g, ' ').trim();
          if (v.length > 12 && sentProtected.some(m => { const mm = m.replace(/\s+/g, ' '); return (mm.includes(v) && v.length >= mm.length * 0.6) || (v.includes(mm) && mm.length >= v.length * 0.6); })) return NodeFilter.FILTER_REJECT;
          return /[A-Z]{2,}[ _-]?\d/i.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        }
      });
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const node of nodes) {
        const out = U.restore(node.nodeValue, tabMap);
        if (out !== node.nodeValue) { node.nodeValue = out; n++; }
      }
    }
    if (n) toast(`Unpiece put back ${n} hidden detail${n > 1 ? 's' : ''} on your screen only.`);
  }
  const mo = new MutationObserver(() => { if (!pending) { pending = true; setTimeout(restoreNow, 250); } });
  const startObserver = () => mo.observe(document.body, { subtree: true, childList: true, characterData: true });
  if (document.body) startObserver(); else document.addEventListener('DOMContentLoaded', startObserver);

  // -------------------------------------------------------------------- files
  // Catches files picked, dropped or pasted into the chat, checks them on this
  // device, and hands the site a clean copy, the original, or nothing.
  const F = globalThis.UnpieceFiles;
  const EXT_ORIGIN = new URL(chrome.runtime.getURL('')).origin;
  let fileBypass = false;
  let readerP = null;

  // PDFs and pictures are read inside a hidden extension page. The site cannot see inside it,
  // and it talks to us over a private channel.
  function reader() {
    if (readerP) return readerP;
    readerP = new Promise((resolve, reject) => {
      const fr = document.createElement('iframe');
      fr.src = chrome.runtime.getURL('reader.html');
      fr.setAttribute('aria-hidden', 'true'); fr.tabIndex = -1;
      fr.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;top:-10px;border:0;opacity:0;pointer-events:none;';
      const timer = setTimeout(() => { readerP = null; fr.remove(); reject(new Error('the reader did not start')); }, 20000);
      fr.addEventListener('load', () => {
        clearTimeout(timer);
        const ch = new MessageChannel(), waiting = new Map();
        let n = 0;
        ch.port1.onmessage = e => {
          const w = waiting.get(e.data && e.data.id);
          if (!w) return;
          if (e.data.progress) return w.progress(e.data.progress);
          waiting.delete(e.data.id);
          e.data.ok ? w.resolve(e.data) : w.reject(new Error(e.data.error));
        };
        fr.contentWindow.postMessage({ type: 'unpiece-port' }, EXT_ORIGIN, [ch.port2]);
        resolve({ ask: (msg, transfer, progress) => new Promise((res, rej) => {
          const id = ++n; waiting.set(id, { resolve: res, reject: rej, progress });
          ch.port1.postMessage({ ...msg, id }, transfer);
        }) });
      }, { once: true });
      (document.body || document.documentElement).appendChild(fr);
    });
    return readerP;
  }

  async function checkFile(file, map) {
    const r = await F.check(file, map);
    if (!r.needsReader) return r;
    const rd = await reader();
    const bytes = await file.arrayBuffer();
    const out = await rd.ask({ kind: r.kind, name: file.name, type: file.type, bytes, map, off: settings.off }, [bytes], msg => toast(msg, 60000));
    return { kind: r.kind, findings: out.findings || [], map: out.map || map, note: out.note, official: !!out.official,
      clean: out.bytes ? new File([out.bytes], out.name, { type: out.type }) : null };
  }

  async function handleFiles(files, deliver, cancel) {
    toast(`Unpiece is checking ${files.length > 1 ? files.length + ' files' : 'your file'} on this device…`, 60000);
    let map = Object.assign({}, tabMap);
    const results = [];
    for (const file of files) {
      try { const r = await checkFile(file, map); map = r.map || map; results.push({ file, ...r }); }
      catch (e) { results.push({ file, findings: [], clean: null, error: true, note: `Could not read ${file.name}: ${e.message}` }); }
    }
    // An official document (certificate, ID card…) is never waved through, even if no single detail was recognised.
    if (!results.some(r => r.findings.length) && results.some(r => r.official)) {
      openFilePanel(results, map, deliver, cancel);
      return;
    }
    if (!results.some(r => r.findings.length)) {
      const odd = results.find(r => r.error || r.kind === null || (r.note && /too big|not checked/.test(r.note)));
      toast(odd ? odd.note + ' Sent as it is.' : `Checked: no private details found in ${files.length > 1 ? 'these files' : 'this file'}.`, 5000);
      deliver(files);
      return;
    }
    openFilePanel(results, map, deliver, cancel);
  }

  function openFilePanel(results, map, deliver, cancel) {
    ensureRoot();
    panelOpen = true; clearMarks();
    clearTimeout(toastTimer);
    const all = results.flatMap(r => r.findings);
    const official = results.some(r => r.official);
    const onlyOfficial = official && !all.length;
    const critical = all.some(f => f.severity === 'critical') || official;
    const slot = shadow.getElementById('slot');
    setHTML(slot, `<div class="card" role="dialog" aria-label="Unpiece">
      <h2>${onlyOfficial ? 'This looks like an official or personal document' : `Private details in your ${results.length > 1 ? 'files' : 'file'}`}</h2>
      ${official ? `<div class="mosaic">Certificates, ID cards and tickets carry names, addresses and ID numbers${onlyOfficial ? ', and Unpiece could not pick them all out' : ''}. Share them with AI only if you must, and only your own.</div>` : ''}
      <p class="sub">Found before uploading to ${esc(ADAPTER.name || SITE)}:</p>
      ${results.map(r => `<p><b>${esc(r.file.name)}</b></p>
        ${r.findings.length ? `<ul>${r.findings.map(f => `<li><b>${esc(f.label)}${levelTag(f)}</b><span class="v">${esc(mask(f.value))}</span></li>`).join('')}</ul>` : `<p class="sub">${r.official ? 'Looks like an official document.' : 'Nothing found.'}</p>`}
        ${r.findings.length && r.note ? `<p class="sub">${esc(r.note)}</p>` : ''}
        ${r.findings.length && !r.note ? `<p class="sub">Clean copy keeps the same format, with labels like ${esc(r.findings[0].tag || '')}.</p>` : ''}`).join('')}
      <div class="row">
        ${onlyOfficial ? `<button class="primary" data-a="block">Don't upload</button>` : `<button class="primary" data-a="clean">Upload clean copy</button>
        <button data-a="block">Don't upload</button>`}
        <button class="warn" data-a="anyway">Upload original</button>
      </div>
      <p class="foot">Checked on your device. Nothing was uploaded.</p>
    </div>`);
    let confirmAnyway = false;
    const close = () => { setHTML(slot, ''); panelOpen = false; if (lastEditor) scheduleMarks(lastEditor); };
    slot.querySelector('.primary').focus();
    const types = [...new Set(all.map(f => f.type))];
    slot.querySelector('.row').addEventListener('click', ev => {
      const a = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-a');
      if (!a) return;
      if (a === 'clean') {
        const before = new Set(Object.keys(tabMap));
        tabMap = Object.assign(tabMap, map);
        rememberNew(before);
        close();
        bg({ type: 'record', site: SITE, categories: [], types, action: 'redacted' });
        deliver(results.map(r => r.clean || r.file));
        toast('Clean copy uploaded. The AI sees labels, you see real values.', 5000);
      } else if (a === 'block') {
        close();
        bg({ type: 'record', site: SITE, categories: [], types, action: 'blocked' });
        cancel();
      } else if (a === 'anyway') {
        if (critical && !confirmAnyway) { confirmAnyway = true; ev.target.textContent = 'Click again: upload real details'; return; }
        close();
        bg({ type: 'record', site: SITE, categories: [], types, action: 'allowed' });
        deliver(results.map(r => r.file));
      }
    });
  }

  const filesOn = () => settings.enabled && F;
  const findFileInput = () => {
    const all = Array.from(document.querySelectorAll(ADAPTER.fileInput || 'input[type="file"]'));
    return all.find(i => i.multiple) || all[0] || null;
  };
  function toInput(el, files) {
    const target = el && document.contains(el) ? el : findFileInput();
    if (!target) { toast('Could not hand the file to this site. Please attach it again.'); return; }
    const dt = new DataTransfer();
    files.forEach(f => dt.items.add(f));
    target.files = dt.files;
    fileBypass = true;
    try { target.dispatchEvent(new Event('input', { bubbles: true })); target.dispatchEvent(new Event('change', { bubbles: true })); }
    finally { fileBypass = false; }
  }
  function redispatch(target, type, files, init) {
    const t = target && document.contains(target) ? target : (document.activeElement || document.body);
    const dt = new DataTransfer();
    files.forEach(f => dt.items.add(f));
    fileBypass = true;
    try {
      if (type === 'drop') {
        t.dispatchEvent(new DragEvent(files.length ? 'drop' : 'dragleave', { bubbles: true, cancelable: true, composed: true, dataTransfer: dt, ...init }));
      } else {
        const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: dt });
        t.dispatchEvent(ev);
        // Some browsers drop the files from a made-up paste; use the site's file picker instead.
        if (files.length && (!ev.clipboardData || ev.clipboardData.files.length !== files.length)) { fileBypass = false; toInput(null, files); }
      }
    } finally { fileBypass = false; }
  }

  // Picking files: the browser fires "input" then "change". Hold both; act on "change".
  ['input', 'change'].forEach(type => window.addEventListener(type, e => {
    const el = e.target;
    if (fileBypass || !filesOn() || !(el instanceof HTMLInputElement) || el.type !== 'file' || !el.files || !el.files.length) return;
    e.stopImmediatePropagation();
    if (type !== 'change') return;
    handleFiles(Array.from(el.files), out => toInput(el, out), () => { el.value = ''; });
  }, true));

  window.addEventListener('drop', e => {
    const files = e.dataTransfer && e.dataTransfer.files;
    if (fileBypass || !filesOn() || !files || !files.length) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const init = { clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY };
    const target = e.target;
    handleFiles(Array.from(files), out => redispatch(target, 'drop', out, init), () => redispatch(target, 'drop', [], init));
  }, true);

  // Pasting a file or screenshot. Pastes that also carry text (copying from Word or Excel) are left alone;
  // their text is checked when you send.
  window.addEventListener('paste', e => {
    const cd = e.clipboardData;
    if (fileBypass || !filesOn() || !cd || !cd.files || !cd.files.length) return;
    if (Array.from(cd.types || []).some(t => t === 'text/plain' || t === 'text/html')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const target = e.target;
    handleFiles(Array.from(cd.files), out => redispatch(target, 'paste', out), () => {});
  }, true);
})();
