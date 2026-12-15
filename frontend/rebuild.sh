#!/bin/sh
# POSIX shell, git, Node.js and npm. The dashboard data is never overwritten.
set -eu
source_dir=$(CDPATH= cd "$(dirname "$0")" && pwd)
dest="$source_dir/../docs/assets"
pin=9ab6d0e9fe4f2a86d625302350a075eb1f2c852b
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
trap 'exit 1' INT TERM
git clone -q --filter=blob:none --depth=1 --no-checkout https://github.com/wekobear/merach-design-system.git "$work/ui"
cd "$work/ui"
git sparse-checkout init --cone
git sparse-checkout set src
if [ "$(git rev-parse HEAD)" != "$pin" ]; then
    git fetch -q --depth=1 origin "$pin"
fi
git checkout -q --detach "$pin"
test "$(git rev-parse HEAD)" = "$pin"
npm ci --no-audit --ignore-scripts --no-fund
cp "$source_dir/dashboard.css" "$source_dir/dashboard.jsx" "$source_dir/build.mjs" .
node build.mjs
git show HEAD:public/assets/logo/logo-en.svg > dist-monitor/merach.svg
git show HEAD:public/assets/logo/logo-app-rounded.svg > dist-monitor/icon.svg
mkdir -p "$dest"
cp dist-monitor/dashboard.css dist-monitor/dashboard.js dist-monitor/merach.svg dist-monitor/icon.svg "$dest/"
