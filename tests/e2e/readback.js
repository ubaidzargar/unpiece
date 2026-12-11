// Reads a cleaned picture back: prints the text OCR can still see, and whether any QR code still decodes.
// Usage: node tests/e2e/readback.js picture.png   -> JSON {text, qr}
const path = require('path');
const { createWorker } = require('tesseract.js');
const jsQR = require('jsqr');
const { PNG } = (() => { try { return require('pngjs'); } catch (e) { return {}; } })();
(async () => {
  const file = process.argv[2];
  const w = await createWorker('eng', 1, { langPath: path.dirname(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')), gzip: true, cacheMethod: 'none' });
  const { data } = await w.recognize(file);
  await w.terminate();
  let qr = null;
  if (PNG) {
    const png = PNG.sync.read(require('fs').readFileSync(file));
    const code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height, { inversionAttempts: 'attemptBoth' });
    qr = code ? code.data : null;
  }
  console.log(JSON.stringify({ text: data.text, qr }));
})();
