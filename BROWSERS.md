# Install Unpiece in your browser

| Browser | File to load | Status |
|---|---|---|
| Chrome | `dist/chrome` | Tested |
| Edge, Brave, Opera, Arc, Vivaldi | `dist/chrome` | Same build as Chrome, needs a check |
| Firefox (computer) | `dist/firefox/manifest.json` | Needs a check |
| Firefox (Android) | `dist/firefox` | Needs a check |
| Safari (Mac, iPhone) | `dist/safari` via Xcode | Needs a check |

## Chrome, Edge, Brave, Opera, Arc, Vivaldi
Open the extensions page (`chrome://extensions`, `edge://extensions`, `brave://extensions`, `opera://extensions`, `vivaldi://extensions`; in Arc use Chrome's). Turn on **Developer mode**, click **Load unpacked**, and pick `dist/chrome`.

## Firefox (computer)
Open `about:debugging`, click **This Firefox**, then **Load Temporary Add-on…**, and pick `dist/firefox/manifest.json`. It stays loaded until Firefox closes.
Click the Unpiece icon. If it shows **Allow on AI chat sites**, click it and say yes.

## Firefox (Android)
Needs Firefox Nightly and the desktop `web-ext` tool over USB. For normal users: install [Unpiece from Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/unpiece-stop-ai-piecing/) in Firefox for Android.

## Safari (Mac, iPhone, iPad)
Needs Xcode on your Mac. Run `./scripts/make-safari.sh`, open the project it makes in Xcode, and press Run.
In Safari: **Settings → Advanced →** turn on **Show features for web developers**; then **Develop → Allow Unsigned Extensions**; then **Settings → Extensions →** turn on Unpiece and set the AI sites to **Allow**.

## Test on each browser
On ChatGPT, send: `My Aadhaar is 7341 8259 0643 and my PAN is ABCPE1234F`
Pass = the panel shows up, and ChatGPT only sees `[AADHAAR_1]` and `[PAN_1]`.
