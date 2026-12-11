# Unpiece

**Stops AI from piecing you together.**

Unpiece is a free, open-source privacy layer for AI chats. It catches private details (Aadhaar, PAN, card numbers, passwords, phone numbers…) *before* you send them to ChatGPT, Claude, Gemini, DeepSeek and others, and swaps them for labels like `[AADHAAR_1]`. When the AI replies, your real values are put back on your screen only.

Its unique feature is **Mosaic Guard**. Small details that look harmless on their own (where you work, your city, your birth month, your child's school) can add up to identify you, because AI services keep every chat. Unpiece keeps a private, encrypted tally of which *kinds* of detail each AI has already seen, and warns you before you send the piece that completes the puzzle. It also offers vaguer wording ("a local school") so you still get a useful answer.

Everything runs on your device. Unpiece has no server, no account, no analytics.

> **Status: v0.4.0 beta.** Website: [unpiece.org](https://unpiece.org). Typing protection tested live on ChatGPT (Chrome). Also included: file and photo checks, Firefox and Safari builds, a desktop guard and proxy, and an Android keyboard. See [TESTING.md](TESTING.md) and [Roadmap](#roadmap).

## What's in this repository

| Folder | What it is | Platforms |
|---|---|---|
| `core/` | The detection library (JavaScript), used by the browser extension | Browser, Node |
| `extension/` | Browser extension | Chrome, Edge, Brave, Firefox, Safari |
| `desktop/` | Unpiece Guard (clipboard guard for desktop AI apps) and Unpiece Proxy (for coding agents like OpenCode and Claude Code). Python, no installs | Mac (Windows experimental) |
| `android/` | Unpiece Keyboard (Kotlin) | Android |
| `rulepacks/rules.json` | The rules, generated from `core/`. Desktop and Android load this, so every platform finds the same things | All |
| `tests/shared/cases.json` | Test cases every platform must pass | All |

## Try it in Chrome (2 minutes)

1. Download or clone this repository.
2. Run `./scripts/build.sh` (runs all tests and builds `dist/chrome` and `dist/firefox`). Needs Node 18+ and Python 3.
3. Open `chrome://extensions`, switch on **Developer mode**, click **Load unpacked**, and choose the `dist/chrome` folder.
4. Open ChatGPT and type: `My Aadhaar is 7341 8259 0643, help me fill a form` then press Enter.
   That number is made up but passes the Aadhaar checksum, so Unpiece will stop it.

Edge and Brave load the same folder the same way.

## How it works

```
You type ──▶ Capture ──▶ Detect ──▶ Mosaic Guard ──▶ You decide ──▶ AI gets safe text
                                                                       │
Your screen ◀── Restore real values ◀── Reply with [LABELS] ◀──────────┘
```

| Step | What happens | Where |
|---|---|---|
| Capture | Listens for Enter and Send clicks in the capture phase, before the website sees them | `extension/content.js` |
| Detect | Pattern → checksum (Verhoeff for Aadhaar, Luhn for cards, mod-97 for IBAN) → context words → confidence | `core/unpiece-core.js` |
| Mosaic Guard | Adds the weights of categories this site already knows plus new ones; warns at 0.80 | `core/unpiece-core.js` |
| Decide | Protect & send · Don't send · Send anyway (critical data needs a second click) | `extension/content.js` |
| Restore | Watches the reply as it streams in and swaps labels back, tolerating `[AADHAAR 1]` style changes | `extension/content.js` |
| Store | Categories and actions only, AES-GCM encrypted, non-exportable key | `extension/background.js` |

## Detects today

Aadhaar (with Verhoeff checksum) · PAN · payment cards (Luhn) · IBAN (mod-97) · US SSN · API keys (OpenAI, AWS, GitHub, Slack, Google) · passwords written as `password: …` · email · Indian mobile and international phone numbers · dates of birth.

Mosaic Guard categories: employer · home town or city · birthday or birth month · child's school · job title · hospital or clinic.

Names and street addresses need a small on-device language model; that is on the roadmap.

## Use the core library in your own app

```js
const Unpiece = require('./core/unpiece-core.js');

const r = Unpiece.analyze('My Aadhaar is 7341 8259 0643', { footprint: { categories: {} } });
// r.findings  -> [{ type: 'aadhaar', severity: 'critical', confidence: 0.98, ... }]

const { text, map } = Unpiece.redact('My Aadhaar is 7341 8259 0643', r.findings);
// text -> 'My Aadhaar is [AADHAAR_1]'   (send this to any AI API)

Unpiece.restore('Enter [AADHAAR_1] in field 3', map);
// -> 'Enter 7341 8259 0643 in field 3'
```

It has no dependencies and works in browsers and Node.

## Tests

```bash
./scripts/build.sh                       # core (39 checks) + desktop (10 tests), then builds
python3 tests/e2e/test_extension.py      # 27 end-to-end checks in real Chrome (needs Playwright)
cd android && ./gradlew test             # Android detector against the shared cases
```

The end-to-end test loads the real extension into Chrome and drives a mock chat page: sensitive messages are held, protected text is sent, replies are restored, Mosaic Guard fires, values survive a reload, CVV is never stored, the passphrase lock works, and everything on disk is encrypted. Testing on your own devices: [TESTING.md](TESTING.md).

## Data promise

Unpiece has **no server**. Nothing you type, and nothing Unpiece stores, is sent to us. Stored values are locked (AES-256-GCM) on your device; an optional passphrase adds a second lock. CVV, OTP, PIN, passwords, API keys and card numbers are never stored at all. See [SECURITY.md](SECURITY.md).

## Roadmap

- [x] Live test on ChatGPT (Chrome)
- [x] Locked vault per site, optional passphrase, never-keep list (v0.2)
- [x] Desktop guard for AI apps (Mac), Android keyboard (v0.2)
- [ ] Verify site adapters on the live Claude, Gemini, DeepSeek, Copilot, Perplexity, Mistral and Grok
- [ ] Sync the Mosaic Guard tally between your own devices: QR code, or your own Google Drive/iCloud (never our server)
- [ ] Argon2id for the passphrase (v0.2 uses PBKDF2-SHA256, 600,000 rounds)
- [ ] On-device name and address detection (small NER model via ONNX Runtime Web)
- [ ] Rule packs as separate JSON files per country, contributed by the community
- [ ] File and image upload warnings
- [ ] Free web tool: check an exported ChatGPT history for your Mosaic score, entirely in the browser
- [ ] Developer middleware: `protect(new OpenAI(...))`
- [ ] iPhone keyboard
- [ ] Translations of the interface

## Contributing

The easiest first contributions are adding your country's ID formats or fixing a site adapter. See [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: see [SECURITY.md](SECURITY.md).

## Licence

Apache License 2.0. See [LICENSE](LICENSE).
