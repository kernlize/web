import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { quickpickle } from 'quickpickle';

const pkg = (name: string, file = 'index.ts') => resolve(import.meta.dirname, 'packages', name, 'src', file);

export default defineConfig({
  plugins: [quickpickle({ stepTimeout: 5000 })],
  resolve: {
    alias: {
      '@kernlize/guard': pkg('guard'),
      '@kernlize/messaging': pkg('messaging'),
      '@kernlize/bridges': pkg('bridges'),
      '@kernlize/ui-model': pkg('ui-model'),
      '@kernlize/preset': pkg('preset'),
      // The subpath comes first: a string alias also matches as a path prefix.
      '@kernlize/kernel/crypto': pkg('kernel', 'crypto/index.ts'),
      '@kernlize/kernel/seal': pkg('kernel', 'seal/index.ts'),
      '@kernlize/kernel/asks': pkg('kernel', 'asks/index.ts'),
      '@kernlize/kernel': pkg('kernel'),
      '@kernlize/modules/messaging/ratchet': pkg('modules', 'messaging/ratchet/index.ts'),
      '@kernlize/modules/messaging/groups': pkg('modules', 'messaging/groups/index.ts'),
      '@kernlize/modules/wm': pkg('modules', 'wm/index.ts'),
      '@kernlize/modules/cache': pkg('modules', 'cache/index.ts'),
      '@kernlize/modules/bridges': pkg('modules', 'bridges/index.ts'),
      '@kernlize/modules/catalog': pkg('modules', 'catalog/index.ts'),
      '@kernlize/modules/scrolls': pkg('modules', 'scrolls/index.ts'),
      '@kernlize/modules/fs': pkg('modules', 'fs/index.ts'),
      '@kernlize/modules/gamepad': pkg('modules', 'gamepad/index.ts'),
      '@kernlize/modules/stacks': pkg('modules', 'stacks/index.ts'),
      '@kernlize/modules/directory': pkg('modules', 'directory/index.ts'),
      '@kernlize/modules/downloads': pkg('modules', 'downloads/index.ts'),
      '@kernlize/modules/uploads': pkg('modules', 'uploads/index.ts'),
      '@kernlize/modules/intents': pkg('modules', 'intents/index.ts'),
      '@kernlize/modules/keys': pkg('modules', 'keys/index.ts'),
      '@kernlize/modules/mailboxes': pkg('modules', 'mailboxes/index.ts'),
      '@kernlize/modules/messaging': pkg('modules', 'messaging/index.ts'),
      '@kernlize/modules/multiplayer': pkg('modules', 'multiplayer/index.ts'),
      '@kernlize/modules/people': pkg('modules', 'people/index.ts'),
      '@kernlize/modules/profiles': pkg('modules', 'profiles/index.ts'),
      '@kernlize/modules/settings': pkg('modules', 'settings/index.ts'),
      '@kernlize/modules/social': pkg('modules', 'social/index.ts'),
      '@kernlize/modules/notifications': pkg('modules', 'notifications/index.ts'),
      '@kernlize/modules/theme': pkg('modules', 'theme/index.ts'),
      '@kernlize/modules': pkg('modules'),
      '@kernlize/core/wm': pkg('core', 'wm/index.ts'),
      '@kernlize/core/crypto': pkg('core', 'crypto/index.ts'),
      '@kernlize/core/cache': pkg('core', 'cache/index.ts'),
      '@kernlize/core/seal': pkg('core', 'seal/index.ts'),
      '@kernlize/core/asks': pkg('core', 'asks/index.ts'),
      '@kernlize/core': pkg('core'),
    },
  },
  test: {
    environment: 'node',
    // Scenarios that connect real peers over loopback take several seconds; every step still has its own five.
    testTimeout: 30_000,
    include: ['packages/*/features/**/*.feature', 'packages/*/src/**/*.test.ts', 'features/**/*.feature', 'apps/web/features/**/*.feature', 'apps/web/src/shell/**/*.test.ts', 'scripts/**/*.test.mjs'],
    setupFiles: ['./features/support/steps.ts'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts', 'apps/web/src/shell/**/*.ts'],
      // Rune stores (`*.svelte.ts`) and Svelte components only run under the Svelte compiler; tests/e2e covers them in Playwright.
      exclude: ['packages/*/src/**/*.test.ts', 'packages/*/src/**/types.ts', 'packages/*/src/**/*.d.ts', 'apps/web/src/shell/**/*.test.ts', 'apps/web/src/shell/**/*.svelte.ts'],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
      reporter: [['text', { skipFull: true }], 'text-summary', 'json-summary'],
    },
  },
});
