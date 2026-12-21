#!/usr/bin/env bash
set -euo pipefail

dmg="$1"
version="$2"
out="$3"

mount="$(mktemp -d)"
trap 'hdiutil detach -quiet "$mount" 2>/dev/null || true' EXIT
hdiutil attach -nobrowse -readonly -quiet -mountpoint "$mount" "$dmg"

app="$mount/r-code.app"
actual="$(/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$app/Contents/Info.plist")"
if [[ "$actual" != "$version" ]]; then
  echo "Expected version $version, found $actual" >&2
  exit 1
fi
name="$(/usr/libexec/PlistBuddy -c "Print CFBundleName" "$app/Contents/Info.plist")"
if [[ ! -d "$app/Contents/Frameworks/$name Helper.app" ]]; then
  echo "Electron cannot start: no helper app is named after CFBundleName '$name'" >&2
  exit 1
fi
codesign --verify --deep --strict "$app"

mkdir -p "$out"
cp "$dmg" "$out/r-code-arm64.dmg"
(cd "$out" && shasum -a 256 r-code-arm64.dmg >r-code-arm64.dmg.sha256)
cat "$out/r-code-arm64.dmg.sha256"
