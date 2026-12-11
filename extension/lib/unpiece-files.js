/*
 * Unpiece files: finds private details inside files and makes a clean copy.
 * Text, CSV, JSON, code, Word (.docx), Excel (.xlsx) and PowerPoint (.pptx).
 * Runs on the device. No network.
 * SPDX-License-Identifier: Apache-2.0
 */
(function (root) {
  'use strict';
  const U = root.Unpiece;

  const TEXT_EXT = /\.(txt|csv|tsv|md|markdown|json|jsonl|xml|html?|ya?ml|ini|cfg|conf|env|log|sql|py|js|mjs|ts|tsx|jsx|java|kt|kts|go|rs|rb|php|c|h|cpp|hpp|cs|swift|sh|bash|zsh|toml|properties|tex|rtf|vcf|ics)$/i;
  const MAX_BYTES = 30 * 1024 * 1024;

  function kind(file) {
    const n = (file.name || '').toLowerCase(), t = file.type || '';
    if (n.endsWith('.docx')) return 'docx';
    if (n.endsWith('.xlsx')) return 'xlsx';
    if (n.endsWith('.pptx')) return 'pptx';
    if (n.endsWith('.pdf') || t === 'application/pdf') return 'pdf';
    if (/^image\/(png|jpe?g|webp|bmp|gif)$/.test(t) || /\.(png|jpe?g|webp|bmp)$/.test(n)) return 'image';
    if (n === '.env' || TEXT_EXT.test(n) || /^text\//.test(t) || t === 'application/json') return 'text';
    return null;
  }

  function cleanName(name, ext) {
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    return `${base}-unpiece${ext || (dot > 0 ? name.slice(dot) : '')}`;
  }

  // Label for each finding, using and growing the shared label map.
  function labelFindings(text, findings, map) {
    if (!findings.length) return { text, map, labelled: [] };
    const r = U.redact(text, findings, map);
    const labelled = findings.map(f => ({ type: f.type, label: f.label, value: f.value, severity: f.severity, level: f.level,
      tag: Object.keys(r.map).find(k => r.map[k] === f.value) }));
    return { text: r.text, map: r.map, labelled };
  }

  function cleanText(text, map) {
    const found = U.detect(text);
    return labelFindings(text, found, map);
  }

  // ------------------------------------------------------------------ zip
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }

  async function unzip(buf) {
    const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Not a zip file');
    const count = v.getUint16(eocd + 10, true);
    let p = v.getUint32(eocd + 16, true);
    const files = [];
    const dec = new TextDecoder();
    for (let i = 0; i < count; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Bad zip directory');
      const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
      const nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
      const off = v.getUint32(p + 42, true);
      const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
      const lnl = v.getUint16(off + 26, true), lxl = v.getUint16(off + 28, true);
      const raw = b.subarray(off + 30 + lnl + lxl, off + 30 + lnl + lxl + csize);
      files.push({ name, data: method === 0 ? raw.slice() : method === 8 ? await inflate(raw) : null });
      if (method !== 0 && method !== 8) throw new Error('Unsupported zip compression');
      p += 46 + nlen + xlen + clen;
    }
    return files;
  }

  async function deflate(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    const cs = new CompressionStream('deflate-raw');
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer());
  }

  async function zip(files) {
    const enc = new TextEncoder(), parts = [], dir = [];
    let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name), crc = crc32(f.data);
      const packed = await deflate(f.data);
      const method = packed && packed.length < f.data.length ? 8 : 0, body = method ? packed : f.data;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, method, true);
      h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true);
      h.setUint32(18, body.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, body);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, method, true);
      c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, body.length, true);
      c.setUint32(24, f.data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      dir.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + body.length;
    }
    const dirSize = dir.reduce((a, x) => a + x.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, dirSize, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...dir, new Uint8Array(e.buffer)]);
  }

  // ------------------------------------------------------------- office xml
  // A value can be split across several runs (<w:t>pieces</w:t>). Join a paragraph,
  // find details, then put the label in the first piece and remove the rest of the value.
  function cleanParagraphs(doc, paraTag, textTag, state) {
    const paras = doc.getElementsByTagName(paraTag);
    let changed = false;
    for (const para of Array.from(paras)) {
      const pieces = Array.from(para.getElementsByTagName(textTag));
      if (!pieces.length) continue;
      let pos = 0;
      const segs = pieces.map(el => { const s = { el, start: pos, text: el.textContent }; pos += s.text.length; s.end = pos; return s; });
      const full = segs.map(s => s.text).join('');
      state.text += full + '\n';
      const found = U.detect(full);
      if (!found.length) continue;
      const r = labelFindings(full, found, state.map);
      state.map = r.map;
      state.findings.push(...r.labelled);
      const spans = found.map((f, i) => ({ start: f.start, end: f.end, tag: r.labelled[i].tag })).sort((a, b) => b.start - a.start);
      for (const sp of spans) {
        let first = true;
        for (const s of segs) {
          if (s.end <= sp.start || s.start >= sp.end) continue;
          const a = Math.max(sp.start, s.start) - s.start, z = Math.min(sp.end, s.end) - s.start;
          s.text = s.text.slice(0, a) + (first ? sp.tag : '') + s.text.slice(z);
          first = false;
        }
      }
      for (const s of segs) { s.el.textContent = s.text; if (/^\s|\s$/.test(s.text)) s.el.setAttribute('xml:space', 'preserve'); }
      changed = true;
    }
    return changed;
  }

  // Excel can keep an Aadhaar or phone number as a plain number in a cell.
  function cleanNumberCells(doc, state) {
    let changed = false;
    const ns = doc.documentElement.namespaceURI;
    for (const c of Array.from(doc.getElementsByTagName('c'))) {
      const t = c.getAttribute('t');
      if (t && t !== 'n') continue;
      const v = c.getElementsByTagName('v')[0];
      if (!v || c.getElementsByTagName('f').length) continue;
      const num = v.textContent;
      if (!/^\d{8,19}$/.test(num)) continue;
      const found = U.detect(num);
      if (!found.length) continue;
      const r = labelFindings(num, found, state.map);
      state.map = r.map; state.findings.push(...r.labelled);
      c.removeChild(v);
      c.setAttribute('t', 'inlineStr');
      const is = doc.createElementNS(ns, 'is'), tt = doc.createElementNS(ns, 't');
      tt.textContent = r.text; is.appendChild(tt); c.appendChild(is);
      changed = true;
    }
    return changed;
  }

  const OFFICE = {
    docx: { parts: /^word\/(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/, para: 'w:p', text: 'w:t' },
    pptx: { parts: /^ppt\/(slides\/slide\d+|notesSlides\/notesSlide\d+)\.xml$/, para: 'a:p', text: 'a:t' },
    xlsx: { parts: /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/, para: 'si', text: 't' },
  };
  const MIME = {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  };

  async function cleanOffice(buf, type, map) {
    const spec = OFFICE[type];
    const entries = await unzip(buf);
    const state = { map, findings: [], text: '' };
    const dec = new TextDecoder(), enc = new TextEncoder();
    let changed = false;
    for (const e of entries) {
      if (!spec.parts.test(e.name)) continue;
      const doc = new DOMParser().parseFromString(dec.decode(e.data), 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) continue;
      let ch = false;
      if (type === 'xlsx' && e.name.includes('worksheets')) {
        ch = cleanParagraphs(doc, 'is', 't', state) | cleanNumberCells(doc, state);
      } else {
        ch = cleanParagraphs(doc, spec.para, spec.text, state);
      }
      if (ch) { e.data = enc.encode(new XMLSerializer().serializeToString(doc)); changed = true; }
    }
    return { findings: state.findings, map: state.map, blob: changed ? await zip(entries) : null, text: state.text };
  }

  /**
   * Checks a file. Returns { kind, findings, map, clean: File|null, note }.
   * PDFs and pictures return kind only; the reader frame handles those.
   */
  async function check(file, map) {
    const k = kind(file);
    if (!k) return { kind: null, findings: [], map, clean: null, note: 'This file type is not checked yet.' };
    if (file.size > MAX_BYTES) return { kind: k, findings: [], map, clean: null, note: 'File is too big to check (over 30 MB).' };
    if (k === 'pdf' || k === 'image') return { kind: k, needsReader: true, findings: [], map, clean: null };
    if (k === 'text') {
      const raw = await file.text();
      const r = cleanText(raw, map);
      return { kind: k, findings: r.labelled, map: r.map, official: U.looksOfficial(raw).official,
        clean: r.labelled.length ? new File([r.text], cleanName(file.name), { type: file.type || 'text/plain' }) : null };
    }
    const r = await cleanOffice(await file.arrayBuffer(), k, map);
    return { kind: k, findings: r.findings, map: r.map, official: U.looksOfficial(r.text).official,
      clean: r.blob ? new File([r.blob], cleanName(file.name), { type: MIME[k] }) : null };
  }

  root.UnpieceFiles = { kind, check, cleanText, cleanName, labelFindings, unzip, zip, crc32 };
})(typeof globalThis !== 'undefined' ? globalThis : this);
