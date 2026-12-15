import { defineConfig } from 'wxt';

// https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: ({ browser, manifestVersion }) => {
    // Hosts every user needs. Anything user-specific (an ICS feed, a self-hosted
    // LLM endpoint) is requested at runtime from the options page instead.
    const hosts = [
      'https://api.anthropic.com/*',
      'https://api.open-meteo.com/*',
      'https://geocoding-api.open-meteo.com/*',
    ];

    return {
      name: 'Downlink — AI Morning Brief',
      short_name: 'Downlink',
      description:
        'AI morning brief for your new tab: calendar, mail, news and markets, summarized by an LLM. Local-first, bring your own key.',
      permissions: ['storage', 'alarms', 'identity', ...(manifestVersion === 2 ? hosts : [])],
      ...(manifestVersion === 3
        ? { host_permissions: hosts, optional_host_permissions: ['https://*/*'], optional_permissions: ['nativeMessaging'] }
        : { optional_permissions: ['https://*/*', 'nativeMessaging'] }),
      ...(browser === 'firefox'
        ? {
            browser_specific_settings: {
              gecko: { id: 'downlink@hover024', strict_min_version: '128.0' },
            },
          }
        : {}),
    };
  },
});
