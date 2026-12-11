// Runs the shared cases that every platform must pass.
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../unpiece-core.js');
const C = require('../../tests/shared/cases.json');

for (const c of C.detect) test(`detect: ${c.text}`, () => {
  const f = U.detect(c.text);
  assert.deepEqual(f.map(x => x.type), c.types);
  if (c.levels) assert.deepEqual(f.map(x => x.level), c.levels);
});
for (const c of C.quasi) test(`quasi: ${c.text}`, () => assert.deepEqual(U.detectQuasi(c.text).map(q => q.category).sort(), [...c.categories].sort()));
for (const c of C.redact) test(`redact: ${c.text}`, () => assert.equal(U.redact(c.text, U.detect(c.text)).text, c.safe));
for (const c of C.restore) test(`restore: ${c.reply}`, () => assert.equal(U.restore(c.reply, c.map), c.out));
for (const c of C.mosaic) test(`mosaic: ${c.text}`, () => {
  const cats = Object.fromEntries(c.known.map(k => [k, true]));
  const r = U.analyze(c.text, { footprint: { categories: cats } });
  assert.equal(r.mosaic.before, c.before); assert.equal(r.mosaic.after, c.after); assert.equal(r.mosaic.crosses, c.crosses);
  if (c.generalised) assert.equal(U.generalise(c.text, r.quasi), c.generalised);
});
