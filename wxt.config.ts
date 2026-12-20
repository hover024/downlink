import { defineConfig } from 'wxt';
import { optionalDataTypes } from './src/core/data-permissions';
import { optionalWebHosts } from './src/core/host-permissions';

// https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  publicDir: 'src/public',
  modules: ['@wxt-dev/module-react'],
  zip: {
    includeSources: [
      'src/**/*', 'native/gmail/*.swift', 'native/gmail/install.sh', 'docs/*.md', 'docs/demo.png',
      'package.json', 'package-lock.json', 'tsconfig.json', 'wxt.config.ts', 'README.md', 'CONTRIBUTING.md', 'LICENSE',
    ],
    excludeSources: ['**/.env*', '**/*.{pem,key,p12,ics}', '**/client_secret*.json'],
  },
  manifest: ({ browser, manifestVersion }) => {
    return {
      name: 'Downlink — AI Morning Brief',
      short_name: 'Downlink',
      description:
        'Start your day with a browser brief from your calendar, inbox, weather and reminders. Try the demo without an account.',
      icons: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' },
      permissions: ['storage', 'alarms', 'identity'],
      ...(manifestVersion === 3
        ? { action: { default_title: 'Open Downlink' }, optional_host_permissions: optionalWebHosts, optional_permissions: ['nativeMessaging'] }
        : { browser_action: { default_title: 'Open Downlink' }, optional_permissions: [...optionalWebHosts, 'nativeMessaging'] }),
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
