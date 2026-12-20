import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Fixed zone so date math in tests is deterministic on any machine / CI.
    env: { TZ: process.env.TZ || 'Europe/Warsaw' },
  },
});
