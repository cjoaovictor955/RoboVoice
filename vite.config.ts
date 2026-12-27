import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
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
  const downloadVersion = process.env.ROBOVOICE_DOWNLOAD_VERSION || release.version;
  if (!/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i.test(downloadVersion)) throw new Error('Versão de download inválida.');
  return {
    base: './',
    // Only the Studio is a dev entry. The exported offline HTML already contains bundled code.
    optimizeDeps: { entries: ['index.html'] },
    plugins: [react(), tailwindcss(), {
      name: 'robovoice-csp',
      apply: 'build',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          // O HTML portátil incorpora os módulos no arquivo. O site usa arquivos externos.
          if (portable) return html;
          const startup = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
          const charset = '<meta charset="UTF-8" />';
          if (!startup || !html.includes(charset)) throw new Error('Revise a política de segurança do index.html.');
          const hash = createHash('sha256').update(startup.replace(/\r\n?/g, '\n')).digest('base64');
          const policy = [
            "default-src 'self'",
            `script-src 'self' 'sha256-${hash}' 'wasm-unsafe-eval'`,
            "worker-src 'self' blob:",
            // O LAME compila os próprios bytes WASM por uma URL data: local no worker.
            "connect-src 'self' blob: data: https://api.groq.com https://api.cerebras.ai https://openrouter.ai https://generativelanguage.googleapis.com",
            "img-src 'self' data: blob:",
            "media-src 'self' data: blob:",
            "style-src 'self' 'unsafe-inline'",
            "object-src 'none'",
            "base-uri 'none'",
            "form-action 'self'",
          ].join('; ');
          return html.replace(charset, `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
        },
      },
    }, {
      name: 'robovoice-version',
      generateBundle(_, bundle) {
        if (portable) return;
        this.emitFile({ type: 'asset', fileName: 'app-version.json', source: JSON.stringify(release) });

        // Apenas a entrada, o Estúdio e suas dependências estáticas. Não
        // seguir imports dinâmicos de IA, exportação ou outras ferramentas.
        const files = new Set<string>();
        function include(file: string) {
          const chunk = bundle[file];
          if (files.has(file) || chunk?.type !== 'chunk') return;
          files.add(file);
          for (const css of chunk.viteMetadata?.importedCss ?? []) files.add(css);
          chunk.imports.forEach(include);
        }
        for (const chunk of Object.values(bundle)) {
          if (chunk.type === 'chunk' && (chunk.isEntry || chunk.name === 'App' || chunk.name === 'SpeechStudio')) {
            include(chunk.fileName);
          }
        }
        const worker = fs.readFileSync(path.resolve(__dirname, 'public/sw.js'), 'utf8');
        const marker = '/* RV_STUDIO_FILES */';
        if (!worker.includes(marker) || ![...files].some(file => file.includes('/SpeechStudio-'))) {
          throw new Error('Não foi possível montar a lista de arquivos offline do Estúdio.');
        }
        this.emitFile({
          type: 'asset', fileName: 'sw.js',
          source: worker.replace(marker, () => [...files].map(file => JSON.stringify(file)).join(',')),
        });
      },
    }],
    define: {
      __ROBOVOICE_VERSION__: JSON.stringify(release.version),
      __ROBOVOICE_DOWNLOAD_VERSION__: JSON.stringify(downloadVersion),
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
