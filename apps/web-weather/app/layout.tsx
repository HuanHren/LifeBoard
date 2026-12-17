import '@fontsource-variable/inter/index.css'
import './globals.css'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'

export const viewport: Viewport = { viewportFit: 'cover' }
export const metadata: Metadata = { title: 'Web Weather', description: 'Weather visualization in LifeBoard' }
export default function WeatherLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body className="antialiased">{children}</body></html>
}
