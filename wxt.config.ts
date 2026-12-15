import { defineConfig } from 'wxt';

export default defineConfig({
  outDir: 'build',
  zip: { excludeSources: ['preferences.local.json', 'test-results/**', 'build/**'] },
  modules: ['@wxt-dev/module-react'],
  manifest: ({ browser }) => ({
    name: 'Sift',
    permissions: ['storage'],
    ...(browser === 'firefox'
      ? { optional_permissions: ['https://api.anthropic.com/*'] }
      : { optional_host_permissions: ['https://api.anthropic.com/*'] }),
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
