#!/usr/bin/env bash
# Builds the browser extension for Chrome/Edge/Brave and for Firefox, after running the tests.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p extension/lib dist
cp core/unpiece-core.js extension/lib/unpiece-core.js
node scripts/export-rules.js
cp rulepacks/rules.json desktop/rules.json
mkdir -p android/app/src/main/assets && cp rulepacks/rules.json android/app/src/main/assets/rules.json
node --test core/test/*.test.js
python3 -m unittest discover -s desktop/tests
rm -rf dist/chrome dist/firefox dist/safari
cp -r extension dist/chrome
cp -r extension dist/firefox
cp -r extension dist/safari
# Firefox runs the background as a script and needs an add-on id.
node -e '
const fs = require("fs"); const p = "dist/firefox/manifest.json"; const m = JSON.parse(fs.readFileSync(p));
m.background = { scripts: ["background.js"] };
// Firefox requires new add-ons to declare data collection; Unpiece collects and transmits nothing.
m.browser_specific_settings = { gecko: { id: "extension@unpiece.org", strict_min_version: "140.0",
                                         data_collection_permissions: { required: ["none"] } },
                                gecko_android: { strict_min_version: "142.0" } };
m.developer = { name: "Snow Stag (Yasir Altaf Zargar)", url: "https://snowstag.com" };
m.host_permissions = m.content_scripts[0].matches;
fs.writeFileSync(p, JSON.stringify(m, null, 2) + "\n");'
# Safari: same files; host access listed so Safari shows the sites up front. Convert on a Mac with scripts/make-safari.sh.
node -e '
const fs = require("fs"); const p = "dist/safari/manifest.json"; const m = JSON.parse(fs.readFileSync(p));
m.host_permissions = m.content_scripts[0].matches;
fs.writeFileSync(p, JSON.stringify(m, null, 2) + "\n");'
(cd dist/chrome && zip -qr ../unpiece-chrome-edge-brave.zip . -x '*.DS_Store')
(cd dist/firefox && zip -qr ../unpiece-firefox.zip . -x '*.DS_Store')
(cd dist/safari && zip -qr ../unpiece-safari-source.zip . -x '*.DS_Store')
echo "Built dist/unpiece-chrome-edge-brave.zip, dist/unpiece-firefox.zip, dist/unpiece-safari-source.zip"
