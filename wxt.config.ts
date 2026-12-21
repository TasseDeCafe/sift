import { defineConfig } from 'wxt';

// Keep packaged artifacts generic even when the working tree has a private profile.
// Preserve WXT's production mode so development paths stay out of distributed JS.
const packaging = process.argv.includes('zip') || process.env.SIFT_RELEASE === '1';

export default defineConfig({
  ...(packaging && { outDirTemplate: '{{browser}}-mv{{manifestVersion}}-release' }),
  vite: () => ({ define: { 'import.meta.env.SIFT_RELEASE': JSON.stringify(packaging) } }),
  outDir: 'build',
  zip: {
    excludeSources: ['preferences.local.json', '.wxt-native/**', 'test-results/**', 'build/**'],
  },
  modules: ['@wxt-dev/module-react'],
  manifest: ({ browser }) => ({
    name: 'Sift – Daily Feed Limits',
    homepage_url: 'https://github.com/TasseDeCafe/sift',
    permissions: ['storage', 'activeTab', 'contextMenus', 'alarms'],
    ...(browser === 'firefox'
      ? { optional_permissions: ['https://api.anthropic.com/*', 'nativeMessaging'] }
      : {
          optional_permissions: ['nativeMessaging'],
          optional_host_permissions: ['https://api.anthropic.com/*'],
        }),
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: 'sift@local.invalid',
          strict_min_version: '142.0',
          data_collection_permissions: {
            required: ['none'],
            optional: ['websiteContent', 'authenticationInfo'],
          },
        },
      },
    }),
  }),
});
