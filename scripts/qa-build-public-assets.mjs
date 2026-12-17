import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const configFile = join(repository, 'vite.config.ts')
const cli = join(repository, 'node_modules', 'vite', 'bin', 'vite.js')
const temporaryParent = realpathSync(tmpdir())
const fixture = mkdtempSync(join(temporaryParent, 'lifeboard-public-build-'))

function assertSafeFixture() {
  assert.equal(dirname(fixture), temporaryParent)
  assert.equal(realpathSync(fixture), fixture)
  assert.equal(lstatSync(fixture).isSymbolicLink(), false)
}

try {
  assertSafeFixture()
  const publicDir = join(fixture, 'public')
  const localDir = join(publicDir, '__local_weather_reference')
  mkdirSync(localDir, { recursive: true })
  writeFileSync(join(localDir, 'sentinel.txt'), 'synthetic local-only reference')
  writeFileSync(join(fixture, 'index.html'), '<!doctype html><title>Build-boundary fixture</title><link rel="icon" href="/favicon.svg">')
  const weatherAsset = join('weather-assets', 'vendor', 'xiaomi', 'haze', 'haze-particle.png')
  mkdirSync(dirname(join(publicDir, weatherAsset)), { recursive: true })
  copyFileSync(join(repository, 'public', 'favicon.svg'), join(publicDir, 'favicon.svg'))
  copyFileSync(join(repository, 'public', weatherAsset), join(publicDir, weatherAsset))

  function assertPublished(outDir) {
    const output = join(fixture, outDir)
    assert.ok(readFileSync(join(output, 'index.html'), 'utf8').includes('Build-boundary fixture'))
    assert.deepEqual(readFileSync(join(output, 'favicon.svg')), readFileSync(join(publicDir, 'favicon.svg')))
    assert.deepEqual(readFileSync(join(output, weatherAsset)), readFileSync(join(publicDir, weatherAsset)))
    assert.throws(() => lstatSync(join(output, '__local_weather_reference')), { code: 'ENOENT' },
      `Vite output ${outDir} must not package local-only references`)
    assert.equal(readFileSync(join(localDir, 'sentinel.txt'), 'utf8'), 'synthetic local-only reference')
  }

  await build({ root: fixture, configFile, logLevel: 'error' })
  assertPublished('dist')

  await build({ root: fixture, configFile, logLevel: 'error', build: { outDir: 'output/configured' } })
  assertPublished('output/configured')

  await build({ root: fixture, configFile, logLevel: 'error', build: {
    rolldownOptions: { output: ['output/rolldown-first', 'output/rolldown-second'].map((dir) => ({ dir: join(fixture, dir) })) },
  } })
  assertPublished('output/rolldown-first')
  assertPublished('output/rolldown-second')

  const result = spawnSync(process.execPath, [cli, 'build', fixture, '--config', configFile,
    '--outDir', 'output/cli', '--logLevel', 'error'], { windowsHide: true, stdio: 'inherit' })
  assert.equal(result.status, 0, String(result.error ?? 'CLI build failed'))
  assertPublished('output/cli')
  const projectSentinel = join(fixture, '__local_weather_reference', 'sentinel.txt')
  mkdirSync(dirname(projectSentinel))
  writeFileSync(projectSentinel, 'project-root data must be untouched')
  for (const unsafe of ['.', 'public', 'public/overlap', '..']) {
    await assert.rejects(build({ root: fixture, configFile, logLevel: 'error', build: { outDir: unsafe } }),
      /Unsafe LifeBoard build output/)
  }
  assert.equal(readFileSync(projectSentinel, 'utf8'), 'project-root data must be untouched')
  assert.equal(readFileSync(join(localDir, 'sentinel.txt'), 'utf8'), 'synthetic local-only reference')
  console.log('PASS: default, configured, CLI-relative and Rolldown Vite outputs publish allowed assets, exclude local references, and reject unsafe outputs.')
} finally {
  assertSafeFixture()
  rmSync(fixture, { recursive: true, force: true })
}
