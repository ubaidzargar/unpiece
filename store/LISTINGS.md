# Store listings (copy and paste)

Privacy policy URL for every store: **https://unpiece.org/privacy.html**
Publisher: **Snow Stag** (https://snowstag.com) · Developer: **Yasir Altaf Zargar**
Product: **Unpiece** · Homepage: **https://unpiece.org** · Support email: **hello@unpiece.org**

Screenshots: `store/screenshots/` has four 1280×800 images and a 440×280 promo tile, made from the real extension with made-up data.

---

## Chrome Web Store (also used for Edge Add-ons)

Upload: `dist/unpiece-chrome-edge-brave.zip`

**Name** (from the manifest): Unpiece — stop AI piecing you together

**Summary** (from the manifest, 131 of 132 characters):
Catches private details before you send them to AI chats, and warns when small details add up to identify you. Runs on your device.

**Category:** Privacy & Security (if not offered: Tools)

**Description:**

> Unpiece catches private details before they reach AI chat websites.
>
> As you type, private details are underlined right in the chat box. When you send a message with an ID number, card number, phone number, email, password, API key, a name or a private link, Unpiece pauses it and shows what it found. One click swaps each detail for a label like [AADHAAR_1], so the AI never sees the real value. When the AI replies with the label, Unpiece shows your real value again, on your screen only.
>
> FILES TOO
> Attach a Word, Excel, PowerPoint, PDF or photo, and Unpiece checks it before it uploads. It offers a clean copy: on a photo of an ID card, certificate or ticket, the names, numbers, addresses and QR codes are covered.
>
> NAMES, USERNAMES AND PRIVATE LINKS
> Names in ordinary sentences, login usernames, shared document and drive links, meeting invites and links that carry a key or token are caught too.
>
> SMART, NOT SPELLING-PICKY
> Unpiece judges what the data is, not how you spell it. Sure matches are paused, likely ones are flagged, and order or invoice numbers are left alone.
>
> MOSAIC GUARD
> Small details look harmless alone: your city, your job, your birth month, your child's school. Together they can identify you. Unpiece keeps a private count of which kinds of detail each AI chat has seen, never the details themselves, and warns you before the piece that completes the picture.
>
> YOU DECIDE
> Switch each kind of detail on or off: ID numbers, cards and bank details, passwords and keys, contact details, names, health and religion, usernames and links.
>
> PRIVATE BY DESIGN
> • Runs on your device. No server, no account, no analytics.
> • Makes no network requests.
> • Card numbers, passwords, OTPs and keys are never stored.
>
> Unpiece is in beta. It catches common details well but cannot promise to catch everything.

**Single purpose:**
Unpiece checks messages and files on AI chat websites for private details before they are sent, and replaces those details with labels.

**Permission justifications:**
- `storage`: Saves the user's settings and an encrypted, on-device record of the kinds of detail each AI site has seen (Mosaic Guard), and encrypted label-to-value pairs so replies can show real values.
- Host access (content scripts on the listed AI chat sites): Needed to check what the user types and attaches on those sites before it is sent, and to show real values in replies. The extension runs on no other sites.
- `web_accessible_resources` (reader.html): A hidden extension page that reads PDFs and pictures on the device. The chat site cannot see inside it.

**Remote code:** No. All code is in the package, including pdf.js and Tesseract OCR (WebAssembly).

**Data usage:** Unpiece does not collect or transmit any user data. Text and files are processed on the device only. Tick no data categories, and tick all three certifications (not sold, not used for unrelated purposes, not used for credit decisions).

---

## Firefox Add-ons (addons.mozilla.org)

Upload: `dist/unpiece-firefox.zip`. The manifest already declares "no data collected", which Firefox requires for new add-ons.

**Summary** (250 characters max): use the Chrome summary.
**Description:** use the Chrome description.
**Categories:** Privacy & Security
**Licence:** Apache License 2.0

**Notes for reviewers:**
> Bundled third-party libraries, unmodified from their official npm releases:
> - pdf.js 4.10.38 (pdfjs-dist): lib/pdf/pdf.min.mjs, lib/pdf/pdf.worker.min.mjs
> - Tesseract.js 5.1.1 and tesseract.js-core 5: lib/ocr/tesseract.min.js, lib/ocr/worker.min.js, lib/ocr/*.wasm.js
> - Tesseract English model 4.0.0_best_int: lib/ocr/lang/eng.traineddata.gz
> - jsQR 1.4.0: lib/qr/jsQR.js
>
> The linter warnings (Function constructor, innerHTML) are all inside these libraries. The add-on's own code builds its panel with DOMParser and escapes every value.
>
> All other code is unminified and written for this add-on. To test: open chatgpt.com, type "My Aadhaar is 7341 8259 0643" (a made-up number that passes the checksum) and press Enter. A panel appears; "Protect & send" replaces the number with [AADHAAR_1].

---

## Google Play (Unpiece Keyboard)

Package name: `org.unpiece.keyboard`

**App name** (30 max): Unpiece Keyboard: AI privacy
**Short description** (80 max): A keyboard that hides your private details before you send them to AI apps.

**Full description:**

> Unpiece Keyboard looks like the keyboard you know, and quietly checks what you type in AI chat apps.
>
> When you type an ID number, card number, phone number, email or password, a strip at the top warns you. One tap on Protect swaps each detail for a label like [AADHAAR_1] before you send, so the AI never sees the real value.
>
> It understands what the data is, not just how you spell it: "adhar", "aadhar" and "aadhaar" all count.
>
> Mosaic Guard notices when small details (your workplace, city, birth month, child's school) would add up to identify you, and suggests vaguer wording.
>
> PRIVATE BY DESIGN
> • No internet permission. The keyboard cannot send anything anywhere.
> • No account, no ads, no analytics.
> • Hidden values are kept in memory only.
>
> Android shows a standard warning for every keyboard app. Unpiece checks text on your phone only.
>
> Unpiece is in beta.

**Category:** Tools
**Data safety form:** No data collected. No data shared. (The app has no internet permission.)
**Ads:** No. **Target audience:** 18+ (or 13+ if you prefer; do not choose children).

**Before production:** run a closed test with at least 12 testers opted in for 14 days in a row (rule for new personal developer accounts). Testers must join through the Play testing link.
