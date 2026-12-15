#!/bin/bash
set -euo pipefail
umask 077

if [[ $(uname -s) != Darwin ]]; then
  printf '%s\n' 'The Gmail helper currently supports macOS.' >&2
  exit 1
fi

if (( $# > 2 )); then
  printf '%s\n' 'Usage: bash native/gmail/install.sh [google-desktop-client.json] [chrome-extension-id]' >&2
  exit 1
fi

client_file=${1:-}
chrome_id=${2:-}
if [[ -n "$chrome_id" && ! "$chrome_id" =~ ^[a-p]{32}$ ]]; then
  printf '%s\n' 'Enter the 32-character Downlink extension ID from chrome://extensions.' >&2
  exit 1
fi

source_dir=$(cd -- "$(dirname -- "$0")" && pwd)
app_dir="$HOME/Library/Application Support/Downlink"
build_dir=$(mktemp -d "${TMPDIR:-/tmp}/downlink-gmail.XXXXXX")
trap 'rm -rf -- "$build_dir"' EXIT

xcrun swiftc -swift-version 5 -O -module-cache-path "$build_dir/cache" \
  "$source_dir/Helper.swift" "$source_dir/Loopback.swift" -o "$build_dir/gmail-helper"
codesign --force --sign - --identifier io.downlink.gmail "$build_dir/gmail-helper"
mkdir -p -- "$app_dir"
helper="$app_dir/gmail-helper"
if ! cmp -s -- "$build_dir/gmail-helper" "$helper"; then
  install -m 700 -- "$build_dir/gmail-helper" "$app_dir/gmail-helper.next"
  mv -f -- "$app_dir/gmail-helper.next" "$helper"
fi

node - "$helper" "$chrome_id" <<'NODE'
const { writeFileSync, mkdirSync, renameSync } = require('node:fs');
const { homedir } = require('node:os');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');

const [, , path, chromeId] = process.argv;
const name = 'io.downlink.gmail';
const root = join(homedir(), 'Library', 'Application Support');
const manifest = { name, description: 'Downlink Gmail OAuth', path, type: 'stdio' };

function register(directory, permissions) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, `${name}.json`);
  const pending = `${file}.${randomUUID()}.tmp`;
  writeFileSync(pending, `${JSON.stringify({ ...manifest, ...permissions }, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  renameSync(pending, file);
}

for (const vendor of ['Mozilla', 'zen']) {
  register(join(root, vendor, 'NativeMessagingHosts'), { allowed_extensions: ['downlink@hover024'] });
}
if (chromeId) {
  register(join(root, 'Google', 'Chrome', 'NativeMessagingHosts'), { allowed_origins: [`chrome-extension://${chromeId}/`] });
}
NODE

if [[ -n "$client_file" ]]; then
  "$helper" --import "$client_file"
fi
printf '%s\n' 'Downlink Gmail helper installed.'
