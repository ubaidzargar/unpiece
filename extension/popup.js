// SPDX-License-Identifier: Apache-2.0
'use strict';
{
  const U = globalThis.Unpiece;
  const Q = Object.fromEntries(U.quasiRules.map(q => [q.id, q]));
  const T = {};                                           // first label of each type (several ID kinds share a type)
  for (const r of U.rules) if (!(r.id in T)) T[r.id] = r.label;
  const $ = id => document.getElementById(id);
  // Builds markup without innerHTML (every value inside is escaped with esc()).
  function setHTML(el, html) { const d = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html'); el.replaceChildren(...d.body.childNodes); }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ACTION = { sent: 'sent', allowed: 'sent with real values', redacted: 'protected', generalised: 'made vaguer', blocked: 'not sent' };

  function render(state) {
    const sites = Object.entries(state.sites || {});
    setHTML($('sites'), sites.length ? sites.map(([site, s]) => {
      const cats = Object.keys(s.categories || {});
      const score = Math.min(1, cats.reduce((a, c) => a + ((Q[c] && Q[c].weight) || 0), 0));
      return `<div class="site"><b>${esc(site)}</b>
        <div class="meter" title="Identifiability score ${score.toFixed(2)}"><i class="${score >= 0.8 ? 'hot' : ''}" style="width:${Math.round(score * 100)}%"></i></div>
        <div class="chips">${cats.map(c => `<span>${esc((Q[c] && Q[c].label) || c)}</span>`).join('') || '<span>nothing yet</span>'}</div></div>`;
    }).join('') : '<p class="empty">Nothing yet. Use an AI chat and Unpiece will keep count here.</p>');
    const ev = (state.events || []).slice(0, 8);
    setHTML($('events'), ev.length ? ev.map(e => {
      const what = [...((e.labels && e.labels.length) ? e.labels : (e.types || []).map(t => T[t] || t)), ...(e.categories || []).map(c => (Q[c] && Q[c].label) || c)];
      return `<li>${esc(new Date(e.at).toLocaleString())}: ${esc(e.site)} · ${esc(ACTION[e.action] || e.action)}${what.length ? ' · ' + esc(what.join(', ')) : ''}</li>`;
    }).join('') : '<li>No activity yet.</li>');
  }

  // Firefox and Safari let people refuse site access. Show a button when any AI site is not allowed.
  const SITES = { origins: (chrome.runtime.getManifest().content_scripts || [])[0]?.matches || [] };
  try {
    chrome.permissions.contains(SITES, ok => { $('access').hidden = !!ok; });
    $('grant').addEventListener('click', () => chrome.permissions.request(SITES, ok => {
      if (ok) { $('access').hidden = true; }
    }));
  } catch (e) { /* no permissions API: access was granted at install */ }

  chrome.runtime.sendMessage({ type: 'getAll' }, state => render(state || {}));
  chrome.storage.local.get(['enabled', 'restore', 'highlight'], s => {
    $('enabled').checked = s.enabled !== false;
    $('restore').checked = s.restore !== false;
    $('highlight').checked = s.highlight !== false;
  });
  $('enabled').addEventListener('change', e => chrome.storage.local.set({ enabled: e.target.checked }));
  $('restore').addEventListener('change', e => chrome.storage.local.set({ restore: e.target.checked }));
  $('highlight').addEventListener('change', e => chrome.storage.local.set({ highlight: e.target.checked }));

  // What to catch: one switch per kind of detail. Off = not caught anywhere (typing, highlights, files).
  chrome.storage.local.get(['off'], s => {
    const off = new Set(Array.isArray(s.off) ? s.off : []);
    const box = $('cats');
    for (const c of globalThis.Unpiece.categories) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox'; input.checked = !off.has(c.id); input.dataset.cat = c.id;
      label.append(c.label + ' ', input);
      box.append(label);
    }
    $('catsnote').hidden = off.size === 0;
    box.addEventListener('change', () => {
      const now = Array.from(box.querySelectorAll('input')).filter(i => !i.checked).map(i => i.dataset.cat);
      $('catsnote').hidden = now.length === 0;
      chrome.storage.local.set({ off: now });
    });
  });

  let armed = false;
  $('clear').addEventListener('click', () => {
    if (!armed) { armed = true; $('clear').textContent = 'Click again to confirm'; return; }
    chrome.runtime.sendMessage({ type: 'clear' }, () => {
      armed = false; $('clear').textContent = 'Forget my footprint';
      render({ sites: {}, events: [] });
    });
  });

  // ---------------------------------------------------------------- vault + passphrase
  const send = msg => new Promise(r => chrome.runtime.sendMessage(msg, r));
  async function renderVault() {
    const v = await send({ type: 'valuesSummary' }) || { counts: {}, mode: 'device', locked: false };
    const sites = Object.entries(v.counts || {});
    if (v.locked) setHTML($('vault'), '<p class="empty">Locked. Unlock below to see and restore hidden values.</p>');
    else setHTML($('vault'), sites.length ? sites.map(([site, n]) =>
      `<div class="vrow"><span>${esc(site)} · ${n} value${n === 1 ? '' : 's'}</span><button class="small" data-site="${esc(site)}">Forget</button></div>`).join('') +
      '<div class="row"><button class="small" id="forgetAll">Forget all values</button></div>'
      : '<p class="empty">None yet. Values you protect are kept here, locked, until you delete them.</p>');
    $('vault').querySelectorAll('button[data-site]').forEach(b => b.addEventListener('click', async () => { await send({ type: 'forgetValues', site: b.dataset.site }); renderVault(); }));
    const fa = $('forgetAll');
    if (fa) { let armed = false; fa.addEventListener('click', async () => { if (!armed) { armed = true; fa.textContent = 'Click again to confirm'; return; } await send({ type: 'forgetValues' }); renderVault(); }); }
    renderPass(v);
  }
  function renderPass(v) {
    const p = $('pass');
    if (v.mode === 'device') {
      setHTML(p, `<p class="note" style="margin-top:0">Values are locked with a key kept on this device. Add a passphrase so they open only after you unlock.</p>
        <div class="row"><input type="password" id="p1" placeholder="New passphrase" autocomplete="new-password"><input type="password" id="p2" placeholder="Repeat" autocomplete="new-password"></div>
        <div class="row"><button id="setp">Add passphrase</button></div><div class="msg" id="pm"></div>`);
      $('setp').addEventListener('click', async () => {
        const a = $('p1').value, b = $('p2').value;
        if (a.length < 8) return ($('pm').textContent = 'Use at least 8 characters.');
        if (a !== b) return ($('pm').textContent = 'The two passphrases differ.');
        $('pm').textContent = 'Locking…';
        const r = await send({ type: 'setPass', pass: a });
        $('pm').textContent = r && r.ok ? 'Added. There is no way to recover a forgotten passphrase.' : (r && r.error) || 'Failed.';
        renderVault();
      });
    } else if (v.locked) {
      setHTML(p, `<div class="row"><input type="password" id="up" placeholder="Passphrase" autocomplete="current-password"><button id="unl">Unlock</button></div><div class="msg" id="pm"></div>`);
      const go = async () => { $('pm').textContent = 'Unlocking…'; const r = await send({ type: 'unlock', pass: $('up').value }); $('pm').textContent = r && r.ok ? '' : (r && r.error) || 'Failed.'; if (r && r.ok) renderVault(); };
      $('unl').addEventListener('click', go); $('up').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    } else {
      setHTML(p, `<p class="note" style="margin-top:0">Unlocked. Locks itself after 30 idle minutes or when the browser closes.</p>
        <div class="row"><button id="lk">Lock now</button></div>
        <div class="row"><input type="password" id="rp" placeholder="Passphrase to remove it" autocomplete="current-password"><button class="small" id="rm">Remove passphrase</button></div><div class="msg" id="pm"></div>`);
      $('lk').addEventListener('click', async () => { await send({ type: 'lock' }); renderVault(); });
      $('rm').addEventListener('click', async () => { const r = await send({ type: 'removePass', pass: $('rp').value }); $('pm').textContent = r && r.ok ? 'Removed.' : (r && r.error) || 'Failed.'; renderVault(); });
    }
  }
  renderVault();
}
