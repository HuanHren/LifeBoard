import { durableLimits } from '@/shared/persistence/durableLimits'
import { createPinia, disposePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TODOS_STORAGE_KEY, TODOS_STORAGE_VERSION } from '@/modules/todos/constants/todos'
import { useTodosStore } from '@/modules/todos/stores/todos'

const taskDraft = { title: 'Fixture task', dueDate: null, label: null }
const countdownDraft = { title: 'Fixture countdown', targetDate: '2027-01-02' }
const now = '2026-12-17T08:00:00.000Z'
const projectEnvelope = (title: string) => JSON.stringify({
  version: TODOS_STORAGE_VERSION,
  tasks: [{ ...taskDraft, title, id: 'fixture-task', completedAt: null, createdAt: now, updatedAt: now }],
  countdowns: [],
})

describe('Todo recovery and write protection', () => {
  let pinia: ReturnType<typeof createPinia>
  let raw: string | null
  let failRead: boolean
  let failWrite: boolean

  beforeEach(() => {
    raw = null
    failRead = false
    failWrite = false
    pinia = createPinia()
    vi.stubGlobal('window', {
      setTimeout,
      localStorage: {
        getItem: (key: string) => {
          if (key !== TODOS_STORAGE_KEY) return null
          if (failRead) throw new DOMException('blocked', 'SecurityError')
          return raw
        },
        setItem: (key: string, value: string) => {
          if (key !== TODOS_STORAGE_KEY) return
          if (failWrite) throw new DOMException('full', 'QuotaExceededError')
          raw = value
        },
      },
    })
  })

  afterEach(() => {
    disposePinia(pinia)
    vi.unstubAllGlobals()
  })

  it.each(['{"truncated":', '{"version":999,"tasks":[],"countdowns":[]}'])(
    'does not replace unreadable planning data through edits or Retry: %s',
    (unreadable) => {
      raw = unreadable
      const store = useTodosStore(pinia)
      store.initializeTodos()

      expect(store.persistenceError).not.toBeNull()
      expect(store.addTask(taskDraft)).toBe(false)
      expect(store.addCountdown(countdownDraft)).toBe(false)
      expect(store.retryPersistence()).toBe(false)
      expect(raw).toBe(unreadable)
    },
  )

  it('re-reads safely after transient storage errors instead of saving an empty list', () => {
    const stored = projectEnvelope('Original task')
    raw = stored
    failRead = true
    const store = useTodosStore(pinia)
    store.initializeTodos()
    failRead = false

    expect(store.retryPersistence()).toBe(true)
    expect(store.tasks.map((task) => task.title)).toEqual(['Original task'])
    expect(raw).toBe(stored)
    expect(store.addTask(taskDraft)).toBe(true)
    expect(store.tasks).toHaveLength(2)
  })

  it('stays protected when in-memory Settings rollback finds corrupt storage', () => {
    raw = '{"bad":'
    const store = useTodosStore(pinia)
    store.initializeTodos()
    store.synchronizeFromSettings([], [])

    expect(store.addTask(taskDraft)).toBe(false)
    expect(raw).toBe('{"bad":')
  })

  it('rejects a new task when the portable task limit has been reached without changing stored data', () => {
    const stored = JSON.parse(projectEnvelope('Original task'))
    stored.tasks = Array.from({ length: durableLimits.tasks }, (_, index) => ({ ...stored.tasks[0], id: 'task-' + index }))
    raw = JSON.stringify(stored)
    const before = raw
    const store = useTodosStore(pinia)
    expect(store.addTask(taskDraft)).toBe(false)
    expect(store.persistenceError).toMatch(/limit/i)
    expect(raw).toBe(before)
  })

  it('keeps the old list and disk bytes when a write hits the quota', () => {
    const stored = projectEnvelope('Original task')
    raw = stored
    const store = useTodosStore(pinia)
    store.initializeTodos()
    failWrite = true

    expect(store.addTask(taskDraft)).toBe(false)
    expect(store.tasks.map((task) => task.title)).toEqual(['Original task'])
    expect(raw).toBe(stored)
    expect(store.persistenceError).toMatch(/full/i)
  })
})
