import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** @type {import('next').NextConfig} */
const config = {
  output: 'export',
  basePath: '/weather-experience',
  trailingSlash: true,
  poweredByHeader: false,
  devIndicators: false,
  turbopack: { root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..') },
}

export default config
