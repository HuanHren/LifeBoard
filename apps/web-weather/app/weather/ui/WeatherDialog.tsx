'use client'

import { X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useI18n } from '../../../../../src/modules/weather/react/ui/i18n'
import './weatherDialog.css'

interface WeatherDialogProps {
  open: boolean
  onClose: () => void
  title: string
  eyebrow?: string
  dataQa?: string
  children: ReactNode
}

export default function WeatherDialog({ open, onClose, title, eyebrow, dataQa, children }: WeatherDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const id = useId()
  const { locale } = useI18n()
  const dismiss = useRef(onClose)
  dismiss.current = onClose
  useLayoutEffect(() => {
    const element = dialog.current
    if (!element || !open) return
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const documentStyle = document.documentElement.style
    const originalOverflow = documentStyle.overflow
    documentStyle.overflow = 'hidden'
    if (typeof element.showModal === 'function') {
      if (!element.open) element.showModal()
    } else element.setAttribute('open', '')
    close.current?.focus({ preventScroll: true })
    return () => {
      if (element.open) { if (typeof element.close === 'function') element.close(); else element.removeAttribute('open') }
      documentStyle.overflow = originalOverflow
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const fallback = (event: KeyboardEvent) => {
      const element = dialog.current
      if (!element || typeof element.showModal === 'function') return
      if (event.key === 'Escape') { event.preventDefault(); dismiss.current(); return }
      if (event.key !== 'Tab') return
      const options = [...element.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), [tabindex="0"]')]
        .filter(node => node.getClientRects().length > 0)
      const to = event.shiftKey ? options.at(-1) : options[0]
      const end = event.shiftKey ? options[0] : options.at(-1)
      if (to && (document.activeElement === end || !element.contains(document.activeElement))) {
        event.preventDefault(); to.focus()
      }
    }
    document.addEventListener('keydown', fallback)
    return () => document.removeEventListener('keydown', fallback)
  }, [open])

  if (!open) return null
  return <dialog ref={dialog} className="wx-sheet" data-wx-scene="light-sheet" data-qa={dataQa}
    aria-labelledby={id} aria-modal="true"
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="wx-sheet__body">
      <header className="wx-sheet__header">
        <div>
          {eyebrow && <p>{eyebrow}</p>}
          <h2 id={id}>{title}</h2>
        </div>
        <button type="button" ref={close} className="wx-sheet__dismiss wx-ui-outline" onClick={onClose}
          aria-label={locale === 'zh' ? '关闭' : 'Close'}><X size={21} aria-hidden="true" /></button>
      </header>
      <div className="wx-sheet__content">{children}</div>
    </div>
  </dialog>
}
