#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node scripts/build-mobile.mjs "$@"
from=build/mobile
if [ "${1:-}" = --offline ]; then from=build/mobile-offline; fi
assets=build/apple/Assets.xcassets
mkdir -p "$assets/AppIcon.appiconset"
cp "$from/index.html" build/apple/index.html
sips -z 1024 1024 assets/emberbyte.png --out "$assets/AppIcon.appiconset/Emberbyte.png" >/dev/null
printf '%s\n' '{"info":{"author":"xcode","version":1}}' > "$assets/Contents.json"
printf '%s\n' '{"images":[{"filename":"Emberbyte.png","idiom":"universal","platform":"ios","size":"1024x1024"}],"info":{"author":"xcode","version":1}}' > "$assets/AppIcon.appiconset/Contents.json"
echo 'Prepared the packaged forum for Xcode.'
