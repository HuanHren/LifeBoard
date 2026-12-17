import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const app = new URL('../apps/web-weather/', import.meta.url)
const require = createRequire(new URL('package.json', app))
const result = spawnSync(process.execPath, [require.resolve('next/dist/bin/next'), 'build'], {
  cwd: fileURLToPath(app),
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
  stdio: 'inherit',
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1

if (process.exitCode === 0) {
  const notices = fileURLToPath(new URL('out/licenses/', app))
  mkdirSync(notices, { recursive: true })
  copyFileSync(fileURLToPath(new URL('../docs/web-weather-attribution.md', import.meta.url)), join(notices, 'Web-Weather.md'))
  for (const [pkg, file, target] of [
    ['next', 'license.md', 'Next.js.md'], ['react', 'LICENSE', 'React.txt'],
    ['react-dom', 'LICENSE', 'React-DOM.txt'], ['scheduler', 'LICENSE', 'React-Scheduler.txt'],
    ['lucide-react', 'LICENSE', 'Lucide.txt'], ['tailwindcss', 'LICENSE', 'Tailwind-CSS.txt'],
    ['@fontsource-variable/inter', 'LICENSE', 'Inter-OFL.txt'],
  ]) {
    copyFileSync(join(dirname(require.resolve(pkg + '/package.json')), file), join(notices, target))
  }
}
