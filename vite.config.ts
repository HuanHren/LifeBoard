import { defineConfig, type Plugin, type ResolvedConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { lstatSync, realpathSync, rmSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, URL } from 'node:url'

const localReferenceName = '__local_weather_reference'

function containsPath(parent: string, child: string) {
  const difference = relative(parent, child)
  return difference === '' || (difference !== '..' && !difference.startsWith(`..${sep}`) && !isAbsolute(difference))
}

// Resolve links even if a newly configured output does not exist yet.
function canonicalPath(path: string): string {
  if (lstatSync(path, { throwIfNoEntry: false })) return realpathSync(path)
  const parent = dirname(path)
  if (parent === path) throw new Error('Cannot resolve LifeBoard build output root.')
  return join(canonicalPath(parent), relative(parent, path))
}

function verifyOutputDirectory(config: ResolvedConfig, outDir: string) {
  const outputPath = canonicalPath(outDir)
  const projectPath = realpathSync(config.root)
  const publicPath = config.publicDir ? canonicalPath(config.publicDir) : null
  if (
    relative(outputPath, outDir) !== '' ||
    containsPath(outputPath, projectPath) ||
    (publicPath && (containsPath(publicPath, outputPath) || containsPath(outputPath, publicPath)))
  ) {
    throw new Error('Unsafe LifeBoard build output: must not resolve through a link or overlap the project root or public directory.')
  }
  return outputPath
}

function stripLocalWeatherReferences(config: ResolvedConfig, outDir: string) {
  const outputPath = verifyOutputDirectory(config, outDir)
  const exactChild = join(outputPath, localReferenceName)
  const candidateStat = lstatSync(exactChild, { throwIfNoEntry: false })
  if (!candidateStat) return

  if (
    dirname(exactChild) !== outputPath ||
    !candidateStat.isDirectory() ||
    candidateStat.isSymbolicLink() ||
    relative(realpathSync(exactChild), exactChild) !== ''
  ) {
    throw new Error('Refusing to remove local-only weather references outside a verified build output.')
  }

  rmSync(exactChild, { recursive: true, force: true })
}

function localWeatherReferenceBoundary(): Plugin {
  let output: { config: ResolvedConfig; outDirs: readonly string[] } | undefined
  return {
    // Vite copies the public directory as a whole; dev can still use local references.
    name: 'lifeboard-remove-local-weather-reference-assets',
    apply: 'build',
    configResolved(config) {
      if (!config.build.write) return
      const options = config.build.rolldownOptions.output
      const outputs = Array.isArray(options) ? options : [options]
      const outDirs = [...new Set(outputs.map((item) => resolve(config.root, item?.dir ?? config.build.outDir)))]
      for (const outDir of outDirs) verifyOutputDirectory(config, outDir)
      output = { config, outDirs }
    },
    writeBundle: {
      order: 'post',
      handler() {
        if (!output) return
        for (const outDir of output.outDirs) stripLocalWeatherReferences(output.config, outDir)
      },
    },
  }
}

export default defineConfig({
  plugins: [vue(), tailwindcss(), localWeatherReferenceBoundary()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
