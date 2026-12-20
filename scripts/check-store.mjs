import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const excluded = /connectNative|sendNativeMessage|connectapi\.garmin|gmail\.googleapis\.com|\/calendar\/v3|\/w\/api\.php|garmin-connect|daily-background/;

for (const target of ['chrome-mv3', 'firefox-mv2']) {
  const directory = join('.output-store', target);
  const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
  const permissions = [...(manifest.permissions ?? []), ...(manifest.optional_permissions ?? [])];
  assert.ok(!permissions.includes('nativeMessaging'), `${target} exposes nativeMessaging`);

  const files = (await readdir(directory, { recursive: true })).filter((path) => path.endsWith('.js'));
  assert.ok(files.includes('background.js'), `${target} is missing the background script`);
  for (const file of files) {
    assert.doesNotMatch(await readFile(join(directory, file), 'utf8'), excluded, `${target}/${file} includes an excluded integration`);
  }
  console.log(`Checked ${target} (${files.length} scripts and manifest)`);
}
