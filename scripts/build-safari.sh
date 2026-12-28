#!/usr/bin/env bash
# Wrap a WebExtension folder in a macOS app so Safari can load it, build it, and open it.
# Needs the full Xcode app (Command Line Tools alone do not include the converter).
#
# Usage: scripts/build-safari.sh [extension_dir] [app_name] [bundle_id]
# Defaults build this repo as "Watched Grayer".
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
EXT_DIR="$(cd "${1:-$REPO_DIR}" && pwd)"
APP_NAME="${2:-Watched Grayer}"
BUNDLE_ID="${3:-local.keraliss.watchedgrayer}"
# Keep the Xcode project outside the extension folder, otherwise the converter
# would bundle the build output into the extension on the next run.
OUT_DIR="${SAFARI_BUILD_DIR:-$HOME/Library/Developer/SafariExtensionBuilds}/$(basename "$EXT_DIR")"

if ! xcrun --find safari-web-extension-converter >/dev/null 2>&1; then
  echo "safari-web-extension-converter not found."
  echo "Install Xcode from the App Store, open it once, then run:"
  echo "  sudo xcode-select -s /Applications/Xcode.app/Contents/Developer"
  exit 1
fi

mkdir -p "$OUT_DIR"

# The generated project references the extension files in place (no copy),
# so after editing the extension you only need to rebuild.
xcrun safari-web-extension-converter "$EXT_DIR" \
  --project-location "$OUT_DIR" \
  --app-name "$APP_NAME" \
  --bundle-identifier "$BUNDLE_ID" \
  --macos-only \
  --no-open \
  --no-prompt \
  --force

PROJECT="$(find "$OUT_DIR" -maxdepth 3 -name '*.xcodeproj' | head -n 1)"

# The converter derives the app ID from the app name, which may not prefix the
# extension ID (Xcode then refuses to embed it). Force the app ID to BUNDLE_ID.
# Handles both the classic project.pbxproj and the newer JSON project.xcproj format.
for PROJECT_FILE in "$PROJECT/project.pbxproj" "$PROJECT/project.xcproj"; do
  [ -f "$PROJECT_FILE" ] || continue
  BUNDLE_ID="$BUNDLE_ID" perl -pi -e \
    's/(PRODUCT_BUNDLE_IDENTIFIER"?\s*[:=]\s*)"?(?![^;,\n]*\.Extension)[^;,\n"]*"?/$1"$ENV{BUNDLE_ID}"/' \
    "$PROJECT_FILE"
done
SCHEME="$(xcodebuild -list -project "$PROJECT" | awk '/Schemes:/{f=1;next} f&&NF{gsub(/^ +/,"");print}' | grep -v -i extension | head -n 1)"

echo "Building scheme: $SCHEME"
xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Debug \
  -derivedDataPath "$OUT_DIR/DerivedData" \
  CODE_SIGN_IDENTITY="-" CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM="" \
  build | tail -n 5

APP="$(find "$OUT_DIR/DerivedData/Build/Products/Debug" -maxdepth 1 -name '*.app' | head -n 1)"
echo "Built: $APP"
open "$APP"
echo "Now enable it in Safari > Settings > Extensions (see README, Safari section)."
