import { defineConfig } from 'vite';

/** Bundles the command line into one dependency-free file, published next to the site at cli/satsheet.mjs. */
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: 'src/cli/main.ts',
    outDir: 'dist/cli',
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'satsheet.mjs', codeSplitting: false, banner: '#!/usr/bin/env node' } },
  },
} as any);
