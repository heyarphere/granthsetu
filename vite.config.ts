import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

/**
 * Stamps a deterministic content hash (derived from dist/index.html +
 * dist/assets/* filenames) into dist/sw.js and writes dist/version.json.
 * This guarantees /sw.js bytes change on every published build so phones
 * always detect and activate updates while preserving offline books.
 */
function stampServiceWorkerVersion() {
  return {
    name: 'stamp-service-worker-version',
    apply: 'build' as const,
    closeBundle(error?: Error): void {
      if (error) return;
      const distDir = path.resolve(__dirname, 'dist');
      const indexPath = path.join(distDir, 'index.html');
      const assetsDir = path.join(distDir, 'assets');
      const swPath = path.join(distDir, 'sw.js');
      if (!fs.existsSync(distDir) || !fs.existsSync(swPath)) return;

      const hash = crypto.createHash('sha256');
      if (fs.existsSync(indexPath)) {
        hash.update(fs.readFileSync(indexPath));
      }
      if (fs.existsSync(assetsDir)) {
        const assetFiles = fs.readdirSync(assetsDir).sort();
        for (const name of assetFiles) {
          hash.update(name);
        }
      }
      const version = hash.digest('hex').slice(0, 12);

      const swSource = fs.readFileSync(swPath, 'utf8');
      const stampedSw = swSource.replaceAll('__BUILD_VERSION__', version);
      fs.writeFileSync(swPath, stampedSw, 'utf8');

      fs.writeFileSync(
        path.join(distDir, 'version.json'),
        JSON.stringify({ version }),
        'utf8',
      );
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      stampServiceWorkerVersion(),
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
