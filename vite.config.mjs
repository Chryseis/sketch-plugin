import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { loadPackageMetadata } from './scripts/version.mjs'
const { version } = loadPackageMetadata()
export default defineConfig({
  root: 'src/ui',
  base: './',
  plugins: [
    react(),
    {
      name: 'kit-preview-csp',
      apply: 'serve',
      transformIndexHtml(html) {
        return html.replace("connect-src 'none'", "connect-src 'self' ws:")
      },
    },
  ],
  define: { __SKETCH_PLUGIN_VERSION__: JSON.stringify(version) },
  build: {
    outDir: '../../dist/SketchUpload.sketchplugin/Contents/Resources/ui',
    emptyOutDir: false,
    target: 'safari15',
    modulePreload: false,
    rollupOptions: { output: { format: 'iife', inlineDynamicImports: true } },
  },
})
