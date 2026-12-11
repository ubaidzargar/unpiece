/*
 * Unpiece reader: a hidden page inside the extension that reads PDFs and pictures.
 * The chat site cannot see inside it. Uses pdf.js (Mozilla) and Tesseract OCR.
 * Everything runs on this device; this page makes no network requests.
 * SPDX-License-Identifier: Apache-2.0
 */
import * as pdfjs from './lib/pdf/pdf.min.mjs';

const U = globalThis.Unpiece, F = globalThis.UnpieceFiles;
const url = p => new URL(p, location.href).href;
pdfjs.GlobalWorkerOptions.workerSrc = url('lib/pdf/pdf.worker.min.mjs');
const MAX_OCR_PAGES = 20;

// ----------------------------------------------------------------------- OCR
let ocr = null;
function getOcr() {
  if (!ocr) {
    ocr = globalThis.Tesseract.createWorker('eng', 1, {
      workerPath: url('lib/ocr/worker.min.js'), corePath: url('lib/ocr/'), langPath: url('lib/ocr/lang'),
      gzip: true, workerBlobURL: false, cacheMethod: 'none',
    });
  }
  return ocr;
}

async function ocrCanvas(canvas, map) {
  // Very large pictures are read at a smaller size; boxes are scaled back.
  const big = Math.max(canvas.width, canvas.height), k = big > 3000 ? 3000 / big : 1;
  let src = canvas;
  if (k < 1) {
    src = new OffscreenCanvas(Math.round(canvas.width * k), Math.round(canvas.height * k));
    src.getContext('2d').drawImage(canvas, 0, 0, src.width, src.height);
  }
  const { data } = await (await getOcr()).recognize(await src.convertToBlob({ type: 'image/png' }));
  let text = '';
  const words = [];
  for (const line of data.lines || []) {
    for (const w of line.words || []) {
      if (text && !text.endsWith('\n')) text += ' ';
      words.push({ start: text.length, end: text.length + w.text.length, b: w.bbox });
      text += w.text;
    }
    text += '\n';
  }
  const found = U.detect(text);
  const r = F.labelFindings(text, found, map);
  const boxes = found.map((f, i) => {
    const ws = words.filter(w => w.start < f.end && w.end > f.start);
    return { tag: r.labelled[i].tag, rects: ws.map(w => ({ x: w.b.x0 / k, y: w.b.y0 / k, w: (w.b.x1 - w.b.x0) / k, h: (w.b.y1 - w.b.y0) / k })) };
  });
  return { findings: r.labelled, map: r.map, boxes, text };
}

// QR codes on ID cards and certificates hold the person's details, so every QR code is covered.
// Looks on a smaller copy for speed; covers one, then looks again (up to 6).
function findQrCodes(canvas) {
  const big = Math.max(canvas.width, canvas.height), k = big > 1400 ? 1400 / big : 1;
  const w = Math.round(canvas.width * k), h = Math.round(canvas.height * k);
  const small = new OffscreenCanvas(w, h), sctx = small.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(canvas, 0, 0, w, h);
  const boxes = [];
  for (let n = 0; n < 6; n++) {
    const img = sctx.getImageData(0, 0, w, h);
    const code = globalThis.jsQR && globalThis.jsQR(img.data, w, h, { inversionAttempts: 'attemptBoth' });
    if (!code) break;
    const L = code.location, xs = [L.topLeftCorner.x, L.topRightCorner.x, L.bottomLeftCorner.x, L.bottomRightCorner.x],
      ys = [L.topLeftCorner.y, L.topRightCorner.y, L.bottomLeftCorner.y, L.bottomRightCorner.y];
    let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = (x1 - x0) * 0.12; x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    sctx.fillStyle = '#fff'; sctx.fillRect(x0, y0, x1 - x0, y1 - y0);          // hide it, then look for another
    boxes.push({ x: x0 / k, y: y0 / k, w: (x1 - x0) / k, h: (y1 - y0) / k });
  }
  return boxes;
}

function coverQr(ctx, boxes) {
  for (const b of boxes) {
    ctx.fillStyle = '#000'; ctx.fillRect(b.x, b.y, b.w, b.h);
    let size = Math.max(10, b.w / 7); ctx.font = `bold ${size}px sans-serif`;
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText('[QR CODE]', b.x + b.w * 0.08, b.y + b.h / 2, b.w * 0.84);
  }
}
const QR_FINDING = n => ({ type: 'qr', label: n > 1 ? `QR codes (${n})` : 'QR code', value: 'QR code', severity: 'high', level: 'high', tag: '[QR CODE]' });

// Cover each detail with a black box and write its label on top, so the AI can still refer to it.
function cover(ctx, boxes) {
  for (const b of boxes) {
    if (!b.rects.length) continue;
    const lines = [];
    for (const r of b.rects) {
      const l = lines.find(l => Math.abs(l.y + l.h / 2 - (r.y + r.h / 2)) < Math.max(l.h, r.h) * 0.6);
      if (l) { const x1 = Math.max(l.x + l.w, r.x + r.w), y1 = Math.max(l.y + l.h, r.y + r.h); l.x = Math.min(l.x, r.x); l.y = Math.min(l.y, r.y); l.w = x1 - l.x; l.h = y1 - l.y; }
      else lines.push({ ...r });
    }
    lines.forEach((r, i) => {
      const pad = Math.max(2, r.h * 0.2);
      ctx.fillStyle = '#000';
      ctx.fillRect(r.x - pad, r.y - pad, r.w + pad * 2, r.h + pad * 2);
      if (i === 0) {
        let size = r.h * 0.9;
        ctx.font = `bold ${size}px sans-serif`;
        while (size > 6 && ctx.measureText(b.tag).width > r.w + pad * 2) { size -= 1; ctx.font = `bold ${size}px sans-serif`; }
        ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
        ctx.fillText(b.tag, r.x - pad + 2, r.y + r.h / 2);
      }
    });
  }
}

async function doImage(bytes, name, type, map, progress) {
  progress('Reading the picture on your device…');
  const bmp = await createImageBitmap(new Blob([bytes], { type }));
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(bmp, 0, 0);
  const r = await ocrCanvas(c, map);
  const qr = findQrCodes(c);
  if (qr.length) r.findings.push(QR_FINDING(qr.length));
  const official = U.looksOfficial(r.text).official;
  if (!r.findings.length) return { findings: [], map, official, note: official ? 'This picture looks like an official document.' : 'Picture read: no private details found.' };
  cover(ctx, r.boxes);
  coverQr(ctx, qr);
  const outType = /jpe?g/.test(type) ? 'image/jpeg' : 'image/png';
  const blob = await c.convertToBlob({ type: outType, quality: 0.92 });
  return { findings: r.findings, map: r.map, official, bytes: await blob.arrayBuffer(), type: outType,
    name: F.cleanName(name, outType === 'image/png' && !/\.png$/i.test(name) ? '.png' : undefined),
    note: 'Clean copy: the same picture with details' + (qr.length ? ' and QR codes' : '') + ' covered.' };
}

// ----------------------------------------------------------------------- PDF
async function doPdf(bytes, name, map, progress) {
  progress('Reading the PDF on your device…');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: true }).promise;
  const texts = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const tc = await (await pdf.getPage(i)).getTextContent();
    texts.push(tc.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : '')).join(''));
  }
  const chars = texts.join('').replace(/\s/g, '').length;
  if (chars >= 25 * pdf.numPages) {
    const all = texts.map((t, i) => (pdf.numPages > 1 ? `--- Page ${i + 1} ---\n` : '') + t).join('\n\n');
    const r = F.cleanText(all, map);
    const official = U.looksOfficial(all).official;
    if (!r.labelled.length) return { findings: [], map, official, note: official ? 'This PDF looks like an official document.' : 'PDF read: no private details found.' };
    return { findings: r.labelled, map: r.map, official, bytes: new TextEncoder().encode(r.text).buffer, type: 'text/plain',
      name: F.cleanName(name, '.txt'), note: 'Clean copy is a text file (.txt) with the PDF\'s text. Pictures inside the PDF are not included.' };
  }
  // Scanned PDF: read each page as a picture.
  const pages = [];
  let findings = [], cur = map, allText = '';
  const n = Math.min(pdf.numPages, MAX_OCR_PAGES);
  for (let i = 1; i <= n; i++) {
    progress(`Reading scanned page ${i} of ${n} on your device…`);
    const page = await pdf.getPage(i);
    const vp1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: 2 });
    const c = new OffscreenCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    // 'print' mode: hidden frames get no screen-paint ticks, which normal mode waits for.
    await page.render({ canvasContext: ctx, viewport: vp, intent: 'print' }).promise;
    const r = await ocrCanvas(c, cur);
    const qr = findQrCodes(c);
    if (qr.length) r.findings.push(QR_FINDING(qr.length));
    cur = r.map; findings = findings.concat(r.findings); allText += r.text + '\n';
    cover(ctx, r.boxes);
    coverQr(ctx, qr);
    const jpg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 })).arrayBuffer());
    pages.push({ jpg, w: c.width, h: c.height, pw: vp1.width, ph: vp1.height });
  }
  const more = pdf.numPages > n ? ` Only the first ${n} pages were checked.` : '';
  const official = U.looksOfficial(allText).official;
  if (!findings.length) return { findings: [], map, official, note: (official ? 'This scan looks like an official document.' : 'Scanned PDF read: no private details found.') + more };
  return { findings, map: cur, official, bytes: imagePdf(pages).buffer, type: 'application/pdf', name: F.cleanName(name),
    note: 'Clean copy: the scanned pages with details covered.' + (more ? more + ' The clean copy has only those pages.' : '') };
}

// A small PDF made of JPEG pages.
function imagePdf(pages) {
  const enc = new TextEncoder(), parts = [], offs = [];
  let size = 0;
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const obj = (id, body, stream) => {
    offs[id] = size;
    put(`${id} 0 obj\n${body}\n`);
    if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); }
    put('endobj\n');
  };
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  pages.forEach((p, i) => {
    const id = 3 + i * 3;
    const draw = enc.encode(`q ${p.pw.toFixed(2)} 0 0 ${p.ph.toFixed(2)} 0 0 cm /Im0 Do Q`);
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.pw.toFixed(2)} ${p.ph.toFixed(2)}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
    obj(id + 1, `<< /Length ${draw.length} >>`, draw);
    obj(id + 2, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>`, p.jpg);
  });
  const count = 3 + pages.length * 3, xref = size;
  put(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) put(String(offs[id]).padStart(10, '0') + ' 00000 n \n');
  put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ------------------------------------------------------------------ messages
// The content script hands over a private MessageChannel port; the chat page cannot read it.
window.addEventListener('message', e => {
  if (!e.data || e.data.type !== 'unpiece-port' || !e.ports || !e.ports[0]) return;
  const port = e.ports[0];
  port.onmessage = async ev => {
    const { id, kind, name, type, bytes, map, off } = ev.data || {};
    U.configure({ off: Array.isArray(off) ? off : [] });
    const progress = msg => port.postMessage({ id, progress: msg });
    try {
      const out = kind === 'pdf' ? await doPdf(bytes, name, map || {}, progress)
        : kind === 'image' ? await doImage(bytes, name, type, map || {}, progress)
        : (() => { throw new Error('Unknown file kind'); })();
      port.postMessage({ id, ok: true, ...out }, out.bytes ? [out.bytes] : []);
    } catch (err) {
      port.postMessage({ id, ok: false, error: String((err && err.message) || err) });
    }
  };
});
