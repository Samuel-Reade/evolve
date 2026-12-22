import { defineConfig } from 'vitest/config';

// These tests simulate minutes of physics. A busy machine should make them slow, not make them fail.
export default defineConfig({ test: { testTimeout: 120_000 } });
