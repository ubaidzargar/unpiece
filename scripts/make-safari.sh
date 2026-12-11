#!/usr/bin/env bash
# Run on a Mac with Xcode installed. Turns dist/safari into an Xcode project for Safari (Mac, iPhone, iPad).
set -euo pipefail
cd "$(dirname "$0")/.."
command -v xcrun >/dev/null || { echo "Install Xcode from the App Store first."; exit 1; }
xcrun safari-web-extension-converter dist/safari \
  --project-location dist/safari-xcode --app-name Unpiece \
  --bundle-identifier org.unpiece.safari --swift --copy-resources --no-open --force
echo "Done. Open dist/safari-xcode/Unpiece/Unpiece.xcodeproj in Xcode and press Run."
