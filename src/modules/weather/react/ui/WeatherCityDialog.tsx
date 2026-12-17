'use client'

import { useEffect, useId, useRef } from 'react'
import { Globe, MapPin, X } from 'lucide-react'
import { useI18n } from './i18n'
import { useWeatherSearch, type SearchWeatherLocations } from './useWeatherSearch'

interface Props {
  searchLocations: SearchWeatherLocations
  chooseLocation: (id: string) => void
  openCities: () => void
  onBack: () => void
  followSavedLocation: () => void
  hasSelectedLocation: boolean
  onClose: () => void
}

/** Same local city controls, without a third-party tile layer or automatic geolocation. */
export function WeatherCityDialog({ searchLocations, chooseLocation, openCities, onBack, followSavedLocation, hasSelectedLocation, onClose }: Props) {
  const { t } = useI18n()
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  function dismiss() {
    // Release the browser's modal focus lock before the parent restores its trigger focus.
    if (dialog.current?.open) dialog.current.close()
    onClose()
  }
  const search = useWeatherSearch(searchLocations, id => {
    chooseLocation(id)
    dismiss()
  })

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    element.showModal()
    element.querySelector('input')?.focus()
    return () => { if (element.open) element.close() }
  }, [])

  return (
    <dialog
      ref={dialog}
      aria-labelledby={title}
      data-qa="react-weather-city-dialog"
      onCancel={event => { event.preventDefault(); dismiss() }}
      onClick={event => { if (event.target === event.currentTarget) dismiss() }}
      className="weather-city-dialog m-auto w-[92vw] max-w-md rounded-2xl border border-[var(--panel-border)] bg-[var(--panel-bg)] p-0 text-[var(--text-primary)] shadow-[var(--panel-shadow)] backdrop-blur-2xl"
    >
      <div className="p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id={title} className="flex items-center gap-2 text-[15px] font-semibold"><Globe size={16} />{t('manageCities')}</h2>
          <button type="button" aria-label={t('closePanel')} className="rounded-lg p-1.5 hover:bg-[var(--surface-hover)]" onClick={dismiss}><X size={16} /></button>
        </div>
        <input {...search.getInputProps(t('searchPlaceholder'))} placeholder={t('searchPlaceholder')}
          className="h-9 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] text-[var(--text-80)]" />
        {search.open && search.results.length > 0 && (
          <div id={search.listId} role="listbox" aria-label={t('searchPlaceholder')}
            className="mt-2 max-h-48 overflow-auto rounded-xl border border-[var(--dropdown-border)] bg-[var(--dropdown-bg)]">
            {search.results.map((place, index) => (
              <button key={place.id} {...search.getResultProps(place, index)}
                className="flex w-full items-start gap-2 border-b border-[var(--border)] px-3 py-2 text-left text-[13px] last:border-0 hover:bg-[var(--surface-hover)] aria-selected:bg-[var(--surface-active)]">
                <MapPin size={13} className="mt-0.5 shrink-0" />{place.label}
              </button>
            ))}
          </div>
        )}
        {search.open && search.status !== 'idle' && (
          <p role="status" className="mt-2 text-[13px] text-[var(--text-70)]">
            {t(search.status === 'loading' ? 'loadingCity' : search.status === 'missing' ? 'noCitiesFound' : 'searchUnavailable')}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-[var(--divider)] pt-3">
          <button type="button" onClick={() => { dismiss(); onBack() }} className="mr-auto text-xs text-[var(--text-60)] underline underline-offset-2">{t('backToLifeBoard')}</button>
          {hasSelectedLocation && (
            <button type="button" onClick={() => { followSavedLocation(); dismiss() }} className="rounded-lg border border-[var(--border-hover)] px-2.5 py-1.5 text-xs hover:bg-[var(--surface-hover)]">{t('savedLocation')}</button>
          )}
          <button type="button" onClick={() => { dismiss(); openCities() }} className="rounded-lg border border-[var(--border-hover)] px-2.5 py-1.5 text-xs hover:bg-[var(--surface-hover)]">{t('manageCities')}</button>
        </div>
      </div>
    </dialog>
  )
}
