// In a clean checkout of wekobear/merach-design-system at 9ab6d0e, run npm ci,
// then copy dashboard.jsx, dashboard.css and build.mjs to the checkout root and run node build.mjs.
import { build } from 'vite';
await build({
  publicDir: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    target: 'es2021',
    outDir: 'dist-monitor',
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: 'dashboard.jsx',
      formats: ['iife'],
      name: 'MerachP16',
      fileName: () => 'dashboard.js',
      cssFileName: 'dashboard',
    },
  },
});
