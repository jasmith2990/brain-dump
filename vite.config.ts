import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Only the app's own files and your Supabase project may load or be talked to. */
function contentRules(): Plugin {
  return {
    name: 'content-rules',
    apply: 'build',
    transformIndexHtml(html) {
      const url = process.env.VITE_SUPABASE_URL ?? /https:\/\/\w+\.supabase\.co/.exec(fs.readFileSync('src/config.ts', 'utf8'))![0];
      const rules = `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob: ${url}; media-src 'self' ${url}; frame-src ${url}; connect-src ${url}; manifest-src 'self'; base-uri 'none'; form-action 'none'`;
      return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${rules}" />`);
    },
  };
}

/** `vite build --mode single` packs everything into one HTML file that opens with a double-click. */
function singleFile(): Plugin {
  return {
    name: 'single-file',
    enforce: 'post',
    // Last of all: Vite fills in its own placeholders in this step too.
    generateBundle: { order: 'post', handler(_, bundle) {
      const page = bundle['index.html'];
      if (page?.type !== 'asset') return;
      let html = String(page.source).replace(/\s*<link rel="(?:apple-touch-icon|manifest)"[^>]*>/g, '');
      const icon = `data:image/svg+xml;base64,${fs.readFileSync(path.resolve('public/icon.svg')).toString('base64')}`;
      html = html.replaceAll('./icon.svg', icon);
      for (const [name, file] of Object.entries(bundle)) {
        if (file.type === 'chunk') {
          html = html.replace(new RegExp(`\\s*<script[^>]*src="[^"]*${name}"[^>]*></script>`), '');
          const code = file.code.replaceAll('</script', '<\\/script');
          html = html.replace('</body>', () => `<script type="module">${code}</script>\n  </body>`);
        } else if (name.endsWith('.css')) {
          html = html.replace(new RegExp(`<link[^>]*href="[^"]*${name}"[^>]*>`), () => `<style>${String(file.source)}</style>`);
        }
        if (name !== 'index.html') delete bundle[name];
      }
      page.source = html;
    } },
  };
}

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    // Relative, so it works in any folder of any website.
    base: './',
    plugins: [react(), tailwindcss(), single ? singleFile() : contentRules()],
    publicDir: single ? false : 'public',
    build: {
      outDir: single ? 'dist-single' : 'dist',
      emptyOutDir: true,
      target: 'es2022',
      chunkSizeWarningLimit: 900,
      ...(single && { modulePreload: false, assetsInlineLimit: Number.MAX_SAFE_INTEGER, cssCodeSplit: false, rolldownOptions: { output: { codeSplitting: false } } }),
    },
  };
});
