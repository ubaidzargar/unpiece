# Contributing to Unpiece

Thank you. Small, focused pull requests are easiest to review.

## Add your country's ID format

Rules are plain data in `BUILTIN_RULES` inside `core/unpiece-core.js`:

```js
{ id: 'nhs', label: 'UK NHS number', severity: 'critical', region: 'GB',
  pattern: '\\b\\d{3}[ -]?\\d{3}[ -]?\\d{4}\\b',
  validator: 'mod11',              // optional: name of a checksum in VALIDATORS
  context: ['nhs', 'nhs number'] } // optional: words that raise confidence
```

- If the ID has a checksum, add it to `VALIDATORS`. A checksum is the best defence against false alarms.
- Add tests to `core/test/core.test.js`: one valid example, one near-miss that must **not** match, and one ordinary sentence that must not match. Use made-up numbers that pass the checksum, never real people's numbers.
- Run `node --test core/test/*.test.js`.

## Fix or add an AI site adapter

Edit `extension/adapters.js`. Each entry is data: the site's hostname, and CSS selectors for the message box, the Send button and the reply area. Check them in the browser's developer tools on the live site, change `status` to `"verified"` with the date, and add the hostname to `matches` in `manifest.json` if it is new.

## Mosaic Guard categories and weights

`QUASI` in `core/unpiece-core.js`. Weight changes should cite a reason (research, user testing). Please keep the `generic` wording neutral and short.

## Ground rules

- No network calls, no analytics, no remote code. Ever.
- Never log or store message text or detected values.
- Keep the core free of dependencies.
