import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const BUILD_ID = Date.now().toString(36);

function otaMetaPlugin() {
  return {
    name: 'ota-meta-plugin',
    closeBundle() {
      const distDir = path.resolve(process.cwd(), 'dist');
      if (fs.existsSync(distDir)) {
        fs.writeFileSync(
          path.join(distDir, 'ota-meta.json'),
          JSON.stringify({ buildId: BUILD_ID, builtAt: new Date().toISOString() }, null, 2)
        );
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), otaMetaPlugin()],
  define: {
    __APP_BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  server: { host: '0.0.0.0', port: 5173 },
  build: {
    target: 'es2020',
    minify: 'esbuild',
    sourcemap: false,
    cssCodeSplit: true,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('lucide-react')) return 'icons-vendor';
            if (/[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react-vendor';
            return 'vendor';
          }
          if (/[\\/]src[\\/]components[\\/](Portals|Shared|Diet)\.jsx/.test(id)) {
            return 'portals-ui';
          }
          return undefined;
        },
      },
    },
  },
});
