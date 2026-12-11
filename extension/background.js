/*
 * Unpiece background service worker: the encrypted footprint store.
 *
 * Stores only categories ("employer", "location") and data types ("aadhaar"),
 * per AI site, with the action taken. Never message text, never actual values.
 * Encrypted with AES-GCM; the key is generated on this device, marked
 * non-extractable, and kept in the extension's own IndexedDB.
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const MAX_EVENTS = 500;

function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('unpiece', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbGet(key) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const r = db.transaction('kv').objectStore('kv').get(key);
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
}
async function idbPut(key, val) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(val, key);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
}

let keyPromise = null;
function getKey() {
  if (!keyPromise) keyPromise = (async () => {
    let key = await idbGet('vaultKey');
    if (!key) {
      key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await idbPut('vaultKey', key);
    }
    return key;
  })();
  return keyPromise;
}

const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function load() {
  const { vault } = await chrome.storage.local.get('vault');
  if (!vault) return { sites: {}, events: [] };
  try {
    const key = await getKey();
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(vault.iv) }, key, unb64(vault.ct));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch (e) {
    // Key lost (e.g. browser data cleared): start fresh rather than fail.
    return { sites: {}, events: [] };
  }
}

let queue = Promise.resolve();
function save(state) {
  queue = queue.then(async () => {
    const key = await getKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(state)));
    await chrome.storage.local.set({ vault: { iv: b64(iv), ct: b64(ct), v: 1 } });
  });
  return queue;
}

let lock = Promise.resolve();
function withState(fn) {
  const run = lock.then(async () => {
    const state = await load();
    const result = await fn(state);
    await save(state);
    return result;
  });
  lock = run.catch(() => {});
  return run;
}


// ---------------------------------------------------------------------------
// Values vault: label -> real value, per site, kept until the user deletes it.
// Never-keep types (CVV, OTP, PIN, passwords, API keys, card numbers) are refused.
//
// Two layers of keys:
//   data key   random 256-bit AES-GCM key that locks the values
//   wrapping   the data key itself is locked either by the device key (default)
//              or by a key made from the user's passphrase (optional, PBKDF2-SHA256)
// When a passphrase is set, the unlocked data key lives only in chrome.storage.session
// (memory, cleared when the browser closes) and locks itself after 30 idle minutes.
// ---------------------------------------------------------------------------
const NEVER_KEEP = ['CVV', 'OTP', 'PASSWORD', 'APIKEY', 'CARD'];
const AUTO_LOCK_MS = 30 * 60 * 1000;
const PBKDF2_ROUNDS = 600000;

const rnd = n => crypto.getRandomValues(new Uint8Array(n));
async function aesKey(raw) { return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); }
async function seal(key, bytes) { const iv = rnd(12); return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes)) }; }
async function open_(key, box) { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct))); }
async function passKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ROUNDS }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function keyInfo() { return (await chrome.storage.local.get('valuesKey')).valuesKey || null; }
async function stamp(info) { info.at = Date.now(); await chrome.storage.local.set({ valuesKey: info }); }

// Returns the raw data key, or null if locked.
async function dataKeyRaw() {
  let info = await keyInfo();
  if (!info) {                                   // first use: make a data key, lock it with the device key
    const raw = rnd(32);
    const box = await seal(await getKey(), raw);
    info = { mode: 'device', wrapped: box };
    await stamp(info);
    return raw;
  }
  if (info.mode === 'device') return open_(await getKey(), info.wrapped);
  const sess = (await chrome.storage.session.get('dk')).dk;
  if (!sess || Date.now() - sess.used > AUTO_LOCK_MS) { await chrome.storage.session.remove('dk'); return null; }
  await chrome.storage.session.set({ dk: { raw: sess.raw, used: Date.now() } });
  return unb64(sess.raw);
}

async function loadValues() {
  const raw = await dataKeyRaw();
  if (!raw) return { locked: true, sites: {} };
  const { values } = await chrome.storage.local.get('values');
  if (!values) return { locked: false, sites: {} };
  try { return { locked: false, sites: JSON.parse(new TextDecoder().decode(await open_(await aesKey(raw), values))) }; }
  catch (e) { return { locked: false, sites: {} }; }
}
async function saveValues(sites) {
  const raw = await dataKeyRaw();
  if (!raw) return false;
  await chrome.storage.local.set({ values: await seal(await aesKey(raw), new TextEncoder().encode(JSON.stringify(sites))) });
  return true;
}

let vlock = Promise.resolve();
function withValues(fn) { const run = vlock.then(fn); vlock = run.catch(() => {}); return run; }

async function setPassphrase(pass) {
  const raw = await dataKeyRaw();
  if (!raw) return { ok: false, error: 'Unlock first.' };
  const salt = rnd(16);
  const info = { mode: 'pass', salt: b64(salt), rounds: PBKDF2_ROUNDS, wrapped: await seal(await passKey(pass, salt), raw) };
  await chrome.storage.session.set({ dk: { raw: b64(raw), used: Date.now() } });
  await stamp(info);
  return { ok: true };
}
async function unlock(pass) {
  const info = await keyInfo();
  if (!info || info.mode !== 'pass') return { ok: true };
  try {
    const raw = await open_(await passKey(pass, unb64(info.salt)), info.wrapped);
    await chrome.storage.session.set({ dk: { raw: b64(raw), used: Date.now() } });
    await stamp(info);
    return { ok: true };
  } catch (e) { return { ok: false, error: 'Wrong passphrase.' }; }
}
async function lockNow() { await chrome.storage.session.remove('dk'); const info = await keyInfo(); if (info) await stamp(info); return { ok: true }; }
async function removePassphrase(pass) {
  const r = await unlock(pass);
  if (!r.ok) return r;
  const raw = await dataKeyRaw();
  await stamp({ mode: 'device', wrapped: await seal(await getKey(), raw) });
  await chrome.storage.session.remove('dk');
  return { ok: true };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    if (msg.type === 'active') {
      if (sender.tab && sender.tab.id !== undefined) {
        chrome.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: '#d6127e' });
        chrome.action.setBadgeText({ tabId: sender.tab.id, text: 'ON' });
      }
      reply({ ok: true });
    } else if (msg.type === 'getFootprint') {
      const state = await load();
      const s = state.sites[msg.site] || { categories: {}, types: {} };
      reply({ categories: s.categories || {} });
    } else if (msg.type === 'record') {
      await withState(state => {
        const s = state.sites[msg.site] || (state.sites[msg.site] = { categories: {}, types: {}, first: Date.now() });
        const shared = msg.action === 'sent' || msg.action === 'allowed' || msg.action === 'redacted' || msg.action === 'generalised';
        if (shared) for (const c of msg.categories || []) s.categories[c] = true;
        if (msg.action === 'allowed') for (const t of msg.types || []) s.types[t] = true;
        s.last = Date.now();
        state.events.unshift({ site: msg.site, action: msg.action, categories: msg.categories || [], types: msg.types || [],
          labels: Array.isArray(msg.labels) ? msg.labels.slice(0, 12).map(String) : [], at: Date.now() });
        state.events.length = Math.min(state.events.length, MAX_EVENTS);
      });
      reply({ ok: true });
    } else if (msg.type === 'getAll') {
      reply(await load());
    } else if (msg.type === 'clear') {
      await withState(state => { state.sites = {}; state.events = []; });
      await chrome.storage.local.remove('values');
      reply({ ok: true });
    } else if (msg.type === 'getValues') {
      const v = await loadValues();
      reply({ locked: v.locked, map: v.sites[msg.site] || {} });
    } else if (msg.type === 'saveValues') {
      const ok = await withValues(async () => {
        const v = await loadValues();
        if (v.locked) return false;
        const site = v.sites[msg.site] || (v.sites[msg.site] = {});
        for (const [label, value] of Object.entries(msg.entries || {})) {
          const tag = (/^\[([A-Z0-9_]+?)_\d+\]$/.exec(label) || [])[1] || '';
          if (!tag || NEVER_KEEP.includes(tag)) continue;        // refuse never-keep types
          site[label] = String(value);
        }
        return saveValues(v.sites);
      });
      reply({ ok });
    } else if (msg.type === 'valuesSummary') {
      const info = await keyInfo();
      const v = await loadValues();
      const counts = Object.fromEntries(Object.entries(v.sites).map(([k, m]) => [k, Object.keys(m).length]));
      reply({ mode: info ? info.mode : 'device', locked: v.locked, counts });
    } else if (msg.type === 'forgetValues') {
      await withValues(async () => {
        if (!msg.site) { await chrome.storage.local.remove('values'); const info = await keyInfo(); if (info) await stamp(info); return; }
        const v = await loadValues(); if (v.locked) return;
        delete v.sites[msg.site]; await saveValues(v.sites);
      });
      reply({ ok: true });
    } else if (msg.type === 'setPass') {
      reply(await withValues(() => setPassphrase(String(msg.pass || ''))));
    } else if (msg.type === 'unlock') {
      reply(await withValues(() => unlock(String(msg.pass || ''))));
    } else if (msg.type === 'lock') {
      reply(await withValues(lockNow));
    } else if (msg.type === 'removePass') {
      reply(await withValues(() => removePassphrase(String(msg.pass || ''))));
    } else {
      reply(null);
    }
  })();
  return true;
});
