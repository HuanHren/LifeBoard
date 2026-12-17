'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ChangeEvent, type PointerEvent } from 'react'

export interface WeatherSearchPlace { id: string; label: string }
export type SearchWeatherLocations = (query: string) => Promise<WeatherSearchPlace[]>

export function useWeatherSearch(searchLocations: SearchWeatherLocations, chooseLocation: (id: string) => void) {
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  const searchRef = useRef(searchLocations)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<WeatherSearchPlace[]>([])
  const [active, setActive] = useState(-1)
  const [status, setStatus] = useState<'idle' | 'loading' | 'missing' | 'error'>('idle')
  useEffect(() => { searchRef.current = searchLocations }, [searchLocations])

  useEffect(() => {
    const normalized = query.trim()
    if (!open || normalized.length < 2) return
    let current = true
    const timeout = window.setTimeout(() => {
      setStatus('loading')
      void searchRef.current(normalized).then(places => {
        if (!current) return
        setResults(places.slice(0, 5))
        setActive(-1)
        setStatus(places.length ? 'idle' : 'missing')
      }).catch(() => {
        if (!current) return
        setResults([])
        setStatus('error')
      })
    }, 400)
    return () => { current = false; window.clearTimeout(timeout) }
  }, [open, query])

  function close() {
    setOpen(false)
    setStatus('idle')
    setActive(-1)
  }

  function select(result: WeatherSearchPlace) {
    chooseLocation(result.id)
    setQuery('')
    setResults([])
    close()
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && query) {
      event.preventDefault()
      event.stopPropagation()
      setQuery('')
      setResults([])
      close()
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && results.length) {
      event.preventDefault()
      setOpen(true)
      const i = event.key === 'ArrowDown' ? (active + 1) % results.length
        : active <= 0 ? results.length - 1 : active - 1
      setActive(i)
      document.getElementById(`${listId}-${i}`)?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter' && open && (results[active] || results.length === 1)) {
      event.preventDefault()
      select(results[active] ?? results[0])
    }
  }

  function getInputProps(label: string) {
    const expanded = open && results.length > 0
    return {
      ref: inputRef,
      type: 'text',
      role: 'combobox' as const,
      value: query,
      'aria-autocomplete': 'list' as const,
      'aria-expanded': expanded,
      'aria-controls': expanded ? listId : undefined,
      'aria-activedescendant': expanded && active >= 0 ? `${listId}-${active}` : undefined,
      'aria-label': label,
      autoComplete: 'off',
      maxLength: 180,
      onFocus: () => setOpen(true),
      onBlur: close,
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        setQuery(event.target.value)
        setResults([])
        setStatus('idle')
        setActive(-1)
        setOpen(true)
      },
      onKeyDown: keyDown,
    }
  }

  function getResultProps(result: WeatherSearchPlace, index: number) {
    return {
      id: `${listId}-${index}`,
      type: 'button' as const,
      role: 'option' as const,
      tabIndex: -1,
      'aria-selected': index === active,
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => event.preventDefault(),
      onClick: () => select(result),
    }
  }

  return { inputRef, open, close, listId, results, status, loading: status === 'loading', getInputProps, getResultProps }
}
