# Unpiece 0.7.1 — publishing kit

Publisher: **Snow Stag** (snowstag.com). Developer: **Yasir Altaf Zargar**. Product: **Unpiece**.

New in 0.7.1: names in ordinary sentences, highlights while typing, usernames and private links,
"What to catch" switches, correct labels in Recent activity.

| Folder | Goes to |
|---|---|
| `chrome/unpiece-chrome-0.7.1.zip` | Chrome Web Store **and** Microsoft Edge Add-ons (same file) |
| `firefox/unpiece-firefox-0.7.1.zip` | Firefox Add-ons |
| `firefox/unpiece-source-0.7.1.zip` | Firefox, only if the reviewer asks for source |
| `npm/` | npm, as `@zargaryasir/unpiece` 0.1.2 |
| `pypi/dist/` | PyPI, as `unpiece` 0.1.2 |
| `screenshots/` | 6 store screenshots (1280×800), promo tile 440×280, icon 128 |
| `LISTINGS.md` | All text to paste: description, permission reasons, reviewer notes |
| `privacy.html` | Upload to unpiece.org/privacy.html if it is not live yet |

Never unzip the store zips. Upload them as they are.

---

## 1. Chrome Web Store (update)

1. chrome.google.com/webstore/devconsole → sign in with the Snow Stag Google account → Unpiece.
2. If the status is **Pending review**: wait, or click **Cancel review** first.
3. **Package** → **Upload new package** → `chrome/unpiece-chrome-0.7.1.zip`.
4. **Store listing** → paste the new Description from `LISTINGS.md` (it has no list of AI names: Google rejects that as keyword spam). Add screenshots 5 and 6.
5. **Save draft** → **Submit for review** → untick "publish automatically" if you want to choose the launch day.

## 2. Firefox Add-ons (new version)

1. addons.mozilla.org/developers → My Add-ons → Unpiece → **Upload New Version**.
2. Upload `firefox/unpiece-firefox-0.7.1.zip`. 0 errors and 9 warnings is expected (all inside pdf.js and Tesseract).
3. Source code question → **No** (our code is not minified). Upload `unpiece-source-0.7.1.zip` only if a reviewer asks.
4. Version notes: *Names, highlights while typing, usernames and private links, and switches to choose what to catch.*
5. Notes to Reviewer: paste the Firefox reviewer notes from `LISTINGS.md`.
6. Update the description and screenshots on the listing page (Edit Product Page).

## 3. Microsoft Edge Add-ons (first time, free)

1. partner.microsoft.com/dashboard/microsoftedge → sign in with the Snow Stag Microsoft account → enrol (free).
2. **Create new extension** → upload `chrome/unpiece-chrome-0.7.1.zip` (the same file as Chrome).
3. Availability: Public, all markets.
4. Properties: category **Productivity** or **Privacy and security**, privacy policy `https://unpiece.org/privacy.html`, website `https://unpiece.org`, support `hello@unpiece.org`.
5. Store listing: the Chrome description, the 6 screenshots, the 440×280 tile.
6. Notes for certification: paste the Firefox reviewer notes. **Publish**.

## 4. npm (update)

```
cd npm
npm test
npm publish --access=public
```

## 5. PyPI (update)

```
cd pypi
python3 -m venv .venv && source .venv/bin/activate
pip install twine
twine upload dist/*
```
Username `__token__`, password: your `pypi-…` token.

## Launch day (after approvals)

Publish on Chrome (if staged) → make the GitHub repo public → post the full video → op-ed and LinkedIn.
