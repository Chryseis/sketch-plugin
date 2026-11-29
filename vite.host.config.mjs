import { createRequire, isBuiltin } from 'node:module'
import { defineConfig } from 'vite'

const require = createRequire(import.meta.url)

// Production and native smoke plugins must use the same Sketch runtime rules.
export function createHostConfig({
  entry = 'src/host/commands/index.ts',
  outDir = 'dist/SketchUpload.sketchplugin/Contents/Sketch',
  baseUrl,
  webBaseUrl,
} = {}) {
  return defineConfig({
    configFile: false,
    publicDir: false,
    resolve: {
      alias: [
        {
          // timers 0.2.1 declares a missing lib/index.js; use its shipped entry.
          find: /^@skpm\/timers$/,
          replacement: require.resolve('@skpm/timers/index.js'),
        },
      ],
    },
    define: {
      ...(baseUrl ? { __SKETCH_API_BASE_URL__: JSON.stringify(baseUrl) } : {}),
      ...(webBaseUrl
        ? { __SKETCH_WEB_BASE_URL__: JSON.stringify(webBaseUrl) }
        : {}),
    },
    plugins: [
      {
        name: 'sketch-runtime-boundary',
        enforce: 'pre',
        resolveId(id) {
          if (isBuiltin(id) && !['util', 'buffer', 'events'].includes(id))
            throw new Error('Unsupported Node module in Sketch host: ' + id)
        },
      },
    ],
    build: {
      target: 'es2017',
      outDir,
      emptyOutDir: false,
      minify: false,
      sourcemap: false,
      lib: { entry, formats: ['cjs'], fileName: () => 'commands.js' },
      rollupOptions: {
        external: /^(sketch(?:\/.*)?|util|buffer)$/,
        output: { exports: 'named', inlineDynamicImports: true },
      },
    },
  })
}

export default createHostConfig()
