import { defineConfig } from 'vitest/config';
// API tests share one Postgres database, so run files one at a time.
export default defineConfig({ test: { fileParallelism: false, testTimeout: 15000 } });
