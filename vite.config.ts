import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'path';
import { defineConfig } from 'vite';

const splitSharedLibraries = (moduleId: string): string | undefined => {
  const normalizedId = moduleId.replaceAll('\\', '/');
  if (!normalizedId.includes('/node_modules/')) return undefined;

  if (
    normalizedId.includes('/react/')
    || normalizedId.includes('/react-dom/')
    || normalizedId.includes('/scheduler/')
  ) {
    return 'react-vendor';
  }

  if (
    normalizedId.includes('/framer-motion/')
    || normalizedId.includes('/motion-dom/')
    || normalizedId.includes('/motion-utils/')
  ) {
    return 'motion-vendor';
  }

  if (normalizedId.includes('/lucide-react/')) return 'icons-vendor';
  return undefined;
};

export default defineConfig(({ mode }) => {
  const portable = mode === 'portable';
  const packageJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')) as { version: string };
  const release = { version: packageJson.version, build: new Date().toISOString() };
  return {
    base: './',
    // Only the Studio is a dev entry. The exported offline HTML already contains bundled code.
    optimizeDeps: { entries: ['index.html'] },
    plugins: [react(), tailwindcss(), {
      name: 'robovoice-version',
      generateBundle() {
        if (!portable) this.emitFile({ type: 'asset', fileName: 'app-version.json', source: JSON.stringify(release) });
      },
    }],
    define: {
      __ROBOVOICE_VERSION__: JSON.stringify(release.version),
      __ROBOVOICE_BUILD_TIME__: JSON.stringify(release.build),
    },
    build: {
      outDir: portable ? 'dist/portable-build' : 'dist/client',
      emptyOutDir: true,
      // O modo portátil precisa concentrar toda a aplicação em um único HTML.
      // No modo web, mantemos o limite padrão como alerta real de regressão.
      chunkSizeWarningLimit: portable ? 5_000 : 500,
      cssCodeSplit: !portable,
      assetsInlineLimit: portable ? Number.MAX_SAFE_INTEGER : undefined,
      rollupOptions: portable
        ? {
            output: {
              inlineDynamicImports: true,
            },
          }
        : {
            output: {
              manualChunks: splitSharedLibraries,
            },
          },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});
