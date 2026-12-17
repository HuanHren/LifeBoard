/** One owner per request channel. Finishing old work cannot release a newer request. */
export function createWeatherRequestSlot<T>() {
  let generation = 0
  let controller: AbortController | null = null
  let active: { key: string | null; promise: Promise<T> } | null = null

  function cancel() {
    generation += 1
    const previous = controller
    controller = null
    active = null
    previous?.abort()
  }

  function begin() {
    cancel()
    const next = new AbortController()
    controller = next
    const started = generation
    return {
      signal: next.signal,
      isCurrent: () => generation === started && !next.signal.aborted,
    }
  }

  function current(key: string | null) {
    return key !== null && active?.key === key ? active.promise : null
  }

  function track(ticket: ReturnType<typeof begin>, key: string | null, run: () => Promise<T>) {
    // Register the promise before running any caller code, including synchronous callbacks.
    let finish!: (value: T) => void
    let reject!: (reason: unknown) => void
    const result = new Promise<T>((resolve, onError) => {
      finish = resolve
      reject = onError
    })
    const promise = result.finally(() => {
      if (ticket.isCurrent()) {
        active = null
        controller = null
      }
    })
    active = { key, promise }
    try {
      void run().then(finish, reject)
    } catch (error) {
      reject(error)
    }
    return promise
  }

  return { begin, cancel, current, track }
}
