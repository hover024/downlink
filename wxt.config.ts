import { defineConfig } from 'wxt';
import { optionalDataTypes } from './src/core/data-permissions';
import { optionalWebHosts } from './src/core/host-permissions';

const storeBuild = process.env.WXT_PUBLIC_STORE_BUILD === 'true';
const nativePermissions = storeBuild ? [] : ['nativeMessaging' as const];
export default defineConfig({
  outDir: storeBuild ? '.output-store' : '.output',
  srcDir: 'src',
  publicDir: 'src/public',
  modules: ['@wxt-dev/module-react'],
  zip: {
    includeSources: [
      'src/**/*', 'scripts/check-store.mjs', ...(storeBuild ? [] : ['native/gmail/*.swift', 'native/gmail/install.sh']), 'docs/*.md', 'docs/demo.png',
      'package.json', 'package-lock.json', 'tsconfig.json', 'wxt.config.ts', 'README.md', 'CONTRIBUTING.md', 'LICENSE',
    ],
    excludeSources: ['**/.env*', '**/*.{pem,key,p12,ics}', '**/client_secret*.json'],
  },
  manifest: ({ browser, manifestVersion }) => {
    return {
      default_locale: 'en',
      name: '__MSG_extensionName__',
      short_name: 'Downlink',
      description: '__MSG_extensionDescription__',
      icons: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' },
      permissions: ['storage', 'alarms', 'identity'],
      ...(manifestVersion === 3
        ? { action: { default_title: '__MSG_openExtension__' }, optional_host_permissions: optionalWebHosts, optional_permissions: nativePermissions }
        : { browser_action: { default_title: '__MSG_openExtension__' }, optional_permissions: [...optionalWebHosts, ...nativePermissions] }),
      ...(browser === 'firefox'
        ? {
            browser_specific_settings: {
              gecko: {
                id: 'downlink@hover024',
                strict_min_version: '140.0',
                data_collection_permissions: { required: ['none'], optional: [...optionalDataTypes] },
              },
              gecko_android: { strict_min_version: '142.0' },
            },
          }
        : {}),
    };
  },
});
