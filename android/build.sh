#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
sdk="${ANDROID_HOME:?Set ANDROID_HOME to your Android SDK directory}"
tools="${ANDROID_BUILD_TOOLS:-$sdk/build-tools/36.0.0}"
platform="$sdk/platforms/android-36/android.jar"
test -r "$platform" && test -x "$tools/aapt2" || { echo "Install Android SDK 36 and Build Tools 36.0.0" >&2; exit 1; }
out=build/android
from=build/mobile
case "${1:-}" in
  --offline) from=build/mobile-offline; out=build/android-offline ;;
  "") ;;
  *) echo "Usage: sh android/build.sh [--offline]" >&2; exit 1 ;;
esac
node scripts/build-mobile.mjs "$@"
mkdir -p "$out"
tmp=$(mktemp -d "$out/work.XXXXXXXX")
mkdir -p "$tmp/assets" "$tmp/res/drawable-nodpi" "$tmp/classes" "$tmp/dex"
cp "$from/index.html" "$tmp/assets/"
cp public/icon-192.png "$tmp/res/drawable-nodpi/emberbyte.png"
"$tools/aapt2" compile --dir "$tmp/res" -o "$tmp/res.zip"
"$tools/aapt2" link --manifest android/AndroidManifest.xml -I "$platform" \
  -A "$tmp/assets" -o "$tmp/base.apk" "$tmp/res.zip"
javac -source 8 -target 8 -encoding UTF-8 -g:none -bootclasspath "$platform:$tools/core-lambda-stubs.jar" \
  -d "$tmp/classes" android/*.java
jar cf "$tmp/classes.jar" -C "$tmp/classes" .
"$tools/d8" --release --min-api 31 --lib "$platform" --output "$tmp/dex" "$tmp/classes.jar"
touch -t 200001010000 "$tmp/dex/classes.dex"
zip -qXj "$tmp/base.apk" "$tmp/dex/classes.dex"
"$tools/zipalign" -f 4 "$tmp/base.apk" "$out/Emberbyte-unsigned.apk"
echo "Unsigned package at $out/Emberbyte-unsigned.apk"
