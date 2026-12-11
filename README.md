# Unpiece

**Stops AI from piecing you together.**

Unpiece is a free, open-source privacy layer for AI chats. It catches private details (ID numbers, card numbers, passwords, names, private links, phone numbers…) *before* you send them to ChatGPT, Claude, Gemini, DeepSeek and others, in files and photos too, and swaps them for labels like `[AADHAAR_1]`. When the AI replies, your real values are put back on your screen only.

Its unique feature is **Mosaic Guard**. Small details that look harmless on their own (where you work, your city, your birth month, your child's school) can add up to identify you, because AI services keep every chat. Unpiece keeps a private, encrypted tally of which *kinds* of detail each AI has already seen, and warns you before you send the piece that completes the puzzle. It also offers vaguer wording ("a local school") so you still get a useful answer.

Everything runs on your device. Unpiece has no server, no account, no analytics.

> **Status: v0.7.1 beta.** Website: [unpiece.org](https://unpiece.org). Published by [Snow Stag](https://github.com/snowstag) ([snowstag.com](https://snowstag.com)), developed by [Yasir Altaf Zargar](https://github.com/ubaidzargar). See [AUTHORS.md](AUTHORS.md).
> **Install:** [Chrome Web Store](https://chromewebstore.google.com/detail/unpiece-%E2%80%94-stop-ai-piecing/mpbcbmahpecfhipfkkmelfndaimjldfn) (also Edge and Brave) · [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/unpiece-stop-ai-piecing/). The stores have 0.7.0; 0.7.1 is in review. The detection engine is on npm ([`@zargaryasir/unpiece`](https://www.npmjs.com/package/@zargaryasir/unpiece)) and PyPI ([`unpiece`](https://pypi.org/project/unpiece/)).
> Also in this repository: Firefox and Safari builds, and a desktop guard and proxy. See [TESTING.md](TESTING.md) and [Roadmap](#roadmap).

## What's in this repository

| Folder | What it is | Platforms |
|---|---|---|
| `core/` | The detection library (JavaScript), used by the browser extension | Browser, Node |
| `packages/` | The same engine packaged for npm and PyPI | Node, Python |
| `extension/` | Browser extension | Chrome, Edge, Brave, Firefox, Safari |
| `desktop/` | Unpiece Guard (clipboard guard for desktop AI apps) and Unpiece Proxy (for coding agents like OpenCode and Claude Code). Python, no installs | Mac (Windows experimental) |
| `rulepacks/rules.json` | The rules, generated from `core/`. The desktop tools and the Python package load this, so every platform finds the same things | All |
| `tests/shared/cases.json` | Test cases every platform must pass | All |

## Install

- **Chrome, Edge, Brave:** [Unpiece on the Chrome Web Store](https://chromewebstore.google.com/detail/unpiece-%E2%80%94-stop-ai-piecing/mpbcbmahpecfhipfkkmelfndaimjldfn)
- **Firefox (desktop and Android):** [Unpiece on Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/unpiece-stop-ai-piecing/)

## Build it yourself (2 minutes)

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

- **ID numbers** from many countries, checked with their check digits where they have one: Aadhaar (Verhoeff), PAN, US SSN, UK National Insurance, Canada SIN, Brazil CPF, Spain DNI/NIE, Italy codice fiscale, Netherlands BSN, France NIR, China ID, Singapore NRIC, South Africa ID, Australia TFN, passports and more.
- **Money:** payment cards (Luhn), card expiry, CVV, IBAN (mod-97), bank accounts and routing numbers, crypto addresses and recovery words.
- **Secrets:** passwords (in many languages), one-time codes, API keys and tokens, private keys, `.env` lines.
- **Contact:** email, phone numbers, IP addresses, street addresses.
- **Names:** in forms ("Name:", "Father's name", "certify that Shri …") and in ordinary sentences: full names, names after a title ("Dr. Mehta") or a cue ("my friend …", "Regards, …"). Uses about 13,000 first names, so rare names and non-Latin scripts can be missed.
- **Usernames and private links:** shared Google Docs/Drive, Dropbox, OneDrive, Zoom, Meet and Teams links, and links carrying a key or token.
- **Health, caste and religion** terms, and **official documents** (certificates, ID cards, tickets) in uploads.
- **Files and photos:** Word, Excel, PowerPoint, PDF and images (read with OCR on the device). The clean copy keeps its format; names, numbers, addresses and QR codes are covered.

Each kind can be switched off in the extension's popup ("What to catch").

Mosaic Guard categories: employer · home town or city · birthday · age · job title · child's school · hospital or clinic · PIN or postal code.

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
./scripts/build.sh                       # core (210 checks) + desktop tests, then builds
python3 tests/e2e/test_extension.py      # 50 end-to-end checks in real Chrome (needs Playwright)
python3 tests/e2e/test_files.py          # 43 file checks: Word, Excel, PDF, photos, OCR read-back
```

The end-to-end test loads the real extension into Chrome and drives a mock chat page: sensitive messages are held, protected text is sent, replies are restored, Mosaic Guard fires, values survive a reload, CVV is never stored, the passphrase lock works, and everything on disk is encrypted. Testing on your own devices: [TESTING.md](TESTING.md).

## Data promise

Unpiece has **no server**. Nothing you type, and nothing Unpiece stores, is sent to us. Stored values are locked (AES-256-GCM) on your device; an optional passphrase adds a second lock. CVV, OTP, PIN, passwords, API keys and card numbers are never stored at all. See [SECURITY.md](SECURITY.md).

## Roadmap

- [x] Live test on ChatGPT (Chrome)
- [x] Locked vault per site, optional passphrase, never-keep list (v0.2)
- [x] Desktop guard for AI apps (Mac) (v0.2)
- [ ] Verify site adapters on the live Claude, Gemini, DeepSeek, Copilot, Perplexity, Mistral and Grok
- [ ] Sync the Mosaic Guard tally between your own devices: QR code, or your own Google Drive/iCloud (never our server)
- [ ] Argon2id for the passphrase (v0.2 uses PBKDF2-SHA256, 600,000 rounds)
- [x] Names in ordinary sentences (name list and cues, v0.7.1)
- [ ] Optional small on-device model for rarer names and non-Latin scripts
- [ ] Rule packs as separate JSON files per country, contributed by the community
- [x] File and photo checks with clean copies (v0.5–0.6)
- [x] Highlights while typing, usernames and private links, "What to catch" switches (v0.7.1)
- [ ] Your own words (client names, case numbers), fix mistakes on the spot, right-click "Hide with Unpiece"
- [ ] Put real values back into files the AI returns, and into copied answers
- [ ] Free web tool: check an exported ChatGPT history for your Mosaic score, entirely in the browser
- [x] Detection engine on npm and PyPI
- [ ] Developer middleware: `protect(new OpenAI(...))`
- [ ] iPhone keyboard
- [ ] Translations of the interface

## Contributing

The easiest first contributions are adding your country's ID formats or fixing a site adapter. See [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: see [SECURITY.md](SECURITY.md).

## Licence

Apache License 2.0. See [LICENSE](LICENSE).
