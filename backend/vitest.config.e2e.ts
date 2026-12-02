import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Démarrage du replica set MongoDB en mémoire (téléchargement du binaire au 1er lancement).
    hookTimeout: 120_000,
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
