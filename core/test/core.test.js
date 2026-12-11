// Run with: node --test core/test
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../unpiece-core.js');

// All numbers below are made up. The Aadhaar-format number passes the
// Verhoeff checksum but is not a real person's number.
const AADHAAR_OK = '7341 8259 0643';
const AADHAAR_TYPO = '7341 8259 0642';

test('Verhoeff accepts a valid number and rejects a one-digit typo', () => {
  assert.equal(U.validators.verhoeff(AADHAAR_OK), true);
  assert.equal(U.validators.verhoeff(AADHAAR_TYPO), false);
});

test('Luhn and IBAN validators', () => {
  assert.equal(U.validators.luhn('4111 1111 1111 1111'), true);
  assert.equal(U.validators.luhn('4111 1111 1111 1112'), false);
  assert.equal(U.validators.iban('GB82 WEST 1234 5698 7654 32'), true);
  assert.equal(U.validators.iban('GB82 WEST 1234 5698 7654 33'), false);
});

test('detects Aadhaar with context at very high confidence', () => {
  const f = U.detect(`My Aadhaar is ${AADHAAR_OK}, please help.`);
  assert.equal(f.length, 1);
  assert.equal(f[0].type, 'aadhaar');
  assert.equal(f[0].severity, 'critical');
  assert.ok(f[0].confidence >= 0.95);
});

test('ignores a 12-digit number that fails the checksum', () => {
  const f = U.detect(`Order no. ${AADHAAR_TYPO} has shipped`);
  assert.equal(f.length, 0);
});

test('detects PAN, card, email, Indian mobile, international phone, SSN, API key, password, DOB', () => {
  const text = 'PAN ABCPE1234F, card 4111 1111 1111 1111, mail aisha.k@example.com, ' +
    'call 98765 43210 or +44 20 7946 0958. SSN 123-45-6789. key sk-abcdefghijklmnopqrstuvwx1234. ' +
    'password: Hunter2025! DOB: 12/03/1994';
  const types = U.detect(text).map(f => f.type);
  for (const t of ['pan', 'card', 'email', 'phone', 'ssn', 'apikey', 'password', 'dob'])
    assert.ok(types.includes(t), `missing ${t} in ${types.join(',')}`);
  assert.equal(types.filter(t => t === 'phone').length, 2);
});

test('does not flag ordinary numbers and prices', () => {
  const f = U.detect('We sold 1250 units for Rs 45,000 in 2025 across 12 districts.');
  assert.equal(f.length, 0);
});

test('redact gives stable numbered labels and restore puts values back', () => {
  const text = `I'm Aisha, Aadhaar ${AADHAAR_OK}, email aisha.k@example.com, again ${AADHAAR_OK}`;
  const { text: safe, map } = U.redact(text, U.detect(text));
  assert.equal(safe, "I'm [NAME_1], Aadhaar [AADHAAR_1], email [EMAIL_1], again [AADHAAR_1]");
  assert.equal(map['[AADHAAR_1]'], AADHAAR_OK);
  const reply = 'Enter [AADHAAR_1] in field 3 and send it to [EMAIL_1].';
  assert.equal(U.restore(reply, map), `Enter ${AADHAAR_OK} in field 3 and send it to aisha.k@example.com.`);
});

test('restore tolerates labels the AI reformats', () => {
  const map = { '[AADHAAR_1]': AADHAAR_OK };
  assert.equal(U.restore('Use [AADHAAR 1] here', map), `Use ${AADHAAR_OK} here`);
  assert.equal(U.restore('Use Aadhaar_1 here', map), `Use ${AADHAAR_OK} here`);
});

test('a second message continues numbering in the same map', () => {
  const first = U.redact('mail a@example.com', U.detect('mail a@example.com'));
  const second = U.redact('mail b@example.com', U.detect('mail b@example.com'), first.map);
  assert.equal(second.text, 'mail [EMAIL_2]');
});

test('detects quasi-identifiers', () => {
  const q = U.detectQuasi("I work at City Bank. I live in Pune. My daughter studies at St. Mary's School.");
  const cats = q.map(x => x.category);
  assert.deepEqual(cats.sort(), ['child_school', 'employer', 'location'].sort());
});

test('Mosaic Guard warns when a new detail completes the profile', () => {
  const footprint = { categories: { employer: true, location: true, birth: true } };
  const text = "My daughter studies at St. Mary's School.";
  const r = U.analyze(text, { footprint });
  assert.equal(r.mosaic.before, 0.6);
  assert.equal(r.mosaic.after, 0.95);
  assert.equal(r.mosaic.crosses, true);
  assert.equal(r.needsReview, true);
  assert.equal(U.generalise(text, r.quasi), 'My daughter studies at a local school.');
});

test('Mosaic Guard stays quiet on a fresh profile with one harmless detail', () => {
  const r = U.analyze('I live in Pune, what should I visit?', { footprint: { categories: {} } });
  assert.equal(r.mosaic.crosses, false);
  assert.equal(r.needsReview, false);
});

test('a direct identifier on top of known details is decisive', () => {
  const r = U.analyze('my email is aisha.k@example.com', { footprint: { categories: { employer: true } } });
  assert.equal(r.mosaic.atRisk, true);
});

test('v0.1.1: catches the exact messages from the first live test', () => {
  const types = t => U.detect(t).map(f => f.type);
  assert.deepEqual(types('hi , my name is imran and my cvv for my card is 245'), ['name', 'cvv']);
  assert.deepEqual(types('my personal details are date of birth is 23/12/1999'), ['dob']);
  // A number the user labels as Aadhaar is caught even if it fails the checksum.
  assert.deepEqual(types('my aadhar number is 1234 5678 9078'), ['aadhaar']);
  assert.deepEqual(types('my otp is 482913'), ['otp']);
  assert.deepEqual(types('account number is 012345678901'), ['bank_account']);
});

test('v0.1.1: name rule takes only the name', () => {
  assert.equal(U.detect('My name is Aisha Khan and I live in Pune')[0].value, 'Aisha Khan');
  assert.equal(U.detect('this is great').length, 0);
});

test('v0.1.3: "call me on <number>" is not a second name', () => {
  const f = U.detect('My name is Aisha Khan, call me on 98765 43210 or mail aisha.k@example.com');
  assert.deepEqual(f.map(x => x.type), ['name', 'phone', 'email']);
  assert.equal(f[0].value, 'Aisha Khan');
});
