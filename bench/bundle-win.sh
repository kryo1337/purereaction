#!/usr/bin/env bash
set -euo pipefail

bench="$(cd "$(dirname "$0")" && pwd)"
repo="$(dirname "$bench")"
out="${1:?give the folder to write the bundle to}"
cache="${BUNDLE_CACHE:-$bench/build/win-downloads}"
node_version="$(node --version)"
chrome_version="161.0.8219.4"
presentmon_version="2.6.1"

fetch() {
  [ -s "$2" ] || curl -fL --retry 3 -o "$2" "$1"
}

if [ -e "$out" ] && [ ! -e "$out/start.cmd" ]; then
  echo "$out exists and is not a bundle" >&2
  exit 1
fi

mkdir -p "$cache"
fetch "https://nodejs.org/dist/$node_version/node-$node_version-win-x64.zip" "$cache/node.zip"
fetch "https://storage.googleapis.com/chrome-for-testing-public/$chrome_version/win64/chrome-win64.zip" "$cache/chrome-win64.zip"
fetch "https://github.com/GameTechDev/PresentMon/releases/download/v$presentmon_version/PresentMon-$presentmon_version-x64.exe" "$cache/PresentMon.exe"

(cd "$repo" && npm run build >/dev/null)
cargo zigbuild --release --target x86_64-pc-windows-gnu --manifest-path "$bench/robot-win/Cargo.toml"

rm -rf "$out/node" "$out/chrome-win64" "$out/page" "$out/bench/lib" "$out/bench/node_modules"
mkdir -p "$out/node" "$out/page" "$out/bench/robot-win" "$out/bench/node_modules"
unzip -q -o -j "$cache/node.zip" '*/node.exe' -d "$out/node"
unzip -q -o "$cache/chrome-win64.zip" -d "$out"
cp "$cache/PresentMon.exe" "$out/PresentMon.exe"
cp -r "$repo/dist/." "$out/page/"
cp "$bench"/*.mjs "$bench/package.json" "$out/bench/"
cp -r "$bench/lib" "$out/bench/lib"
cp -r "$bench/node_modules/playwright-core" "$out/bench/node_modules/"
cp "$bench/robot-win/target/x86_64-pc-windows-gnu/release/robot-win.exe" "$out/bench/robot-win/"
sed 's/\r$//; s/$/\r/' "$bench/lib/windows/start.cmd" > "$out/start.cmd"
du -sh "$out"
