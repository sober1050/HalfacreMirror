import { cp } from 'node:fs/promises';
import { defineConfig } from 'tsup';
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    migrate: 'scripts/migrate.ts',
    seed: 'scripts/seed.ts',
    'repair-sessions': 'scripts/repair-sessions.ts',
  },
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  outDir: 'dist',
  noExternal: ['@halfacre/contracts'],
  external: ['pg'],
  clean: true,
  sourcemap: true,
  onSuccess: async () => {
    await cp('migrations', 'dist/migrations', { recursive: true });
  },
});
