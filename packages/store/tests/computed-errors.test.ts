import { describe, expect, test, vi } from 'vitest'
import { batch, createAtom, createStore } from '../src'

function setup(initialValue = 1) {
  const input = createAtom(initialValue)
  const error = new Error('negative')
  const getter = vi.fn(() => {
    const value = input.get()
    if (value < 0) {
      throw error
    }
    return value * 2
  })
  return { input, computed: createAtom(getter), getter, error }
}

function setupFailingComparison() {
  const input = createAtom(0)
  const computed = createAtom(() => input.get(), {
    compare: (prev, next) => {
      if (next === 1) throw new Error('compare failed')
      return prev === next
    },
  })
  return { input, computed }
}

describe('computed atom errors', () => {
  test.each([false, true])(
    'a recovered comparison does not interrupt the batch (subscribed: %s)',
    (subscribed) => {
      const { input, computed } = setupFailingComparison()
      const save = createAtom(0)
      const next = vi.fn()
      save.subscribe(() => {
        throw new Error('save failed')
      })
      save.subscribe(next)
      if (subscribed) computed.subscribe({})

      expect(computed.get()).toBe(0)
      expect(() => {
        batch(() => {
          input.set(1)
          expect(() => computed.get()).toThrow('compare failed')
          input.set(2)
          expect(computed.get()).toBe(2)
          save.set(1)
        })
      }).toThrow('save failed')
      expect(next).toHaveBeenCalledExactlyOnceWith(1)
    },
  )

  test('a caught comparison in a subscriber does not defer notifications to another update', () => {
    const { input, computed } = setupFailingComparison()
    const save = createAtom(0)
    const search = createAtom(0)
    const seen: Array<string> = []
    computed.get()
    input.set(1)
    save.subscribe(() => {
      expect(() => computed.get()).toThrow('compare failed')
    })
    save.subscribe(() => {
      throw new Error('save failed')
    })
    save.subscribe(() => seen.push('save'))
    search.subscribe(() => seen.push('search'))

    expect(() => save.set(1)).toThrow('save failed')
    seen.push('caught')
    search.set(1)
    expect(seen).toEqual(['save', 'caught', 'search'])
    expect(() => computed.get()).toThrow('compare failed')
  })

  test.each(['direct', 'nested'])(
    'a failed comparison during a %s update stops delivery before a stale read',
    (mode) => {
      const { input, computed } = setupFailingComparison()
      const seen: Array<[number, number]> = []
      // Check the computed dependency before the next observer reads it.
      computed.subscribe({})
      input.subscribe((value) => seen.push([value, computed.get()]))

      const trigger = mode === 'direct' ? input : createAtom(0)
      if (mode === 'nested') trigger.subscribe((value) => input.set(value))

      expect(() => trigger.set(1)).toThrow('compare failed')
      input.set(2)
      expect(seen).toEqual([[2, 2]])
    },
  )

  test('a failed comparison after a subscriber error preserves the first error and notification order', () => {
    const { input, computed } = setupFailingComparison()
    const seen: Array<string> = []
    input.subscribe((value) => {
      if (value === 1) throw new Error('subscriber failed')
    })
    computed.subscribe((value) => seen.push(`computed:${value}`))
    input.subscribe((value) => seen.push(`input:${value}`))

    expect(() => input.set(1)).toThrow('subscriber failed')
    expect(() => computed.get()).toThrow('compare failed')
    input.set(2)
    expect(seen).toEqual(['computed:2', 'input:2'])
  })

  test('an interrupted getter stays subscribed to the input that can recover it', () => {
    const save = createAtom(0)
    const { input, computed } = setupFailingComparison()
    const total = createAtom(() => computed.get() + input.get())
    const seen: Array<number> = []
    save.subscribe(() => {
      throw new Error('save failed')
    })
    total.subscribe((value) => seen.push(value))

    expect(() => {
      batch(() => {
        save.set(1)
        input.set(1)
      })
    }).toThrow('save failed')
    input.set(2)
    input.set(3)
    expect(seen).toEqual([4, 6])
  })

  test('reports a getter error to observers without throwing from set()', () => {
    const { input, computed, error } = setup()
    const next = vi.fn()
    const onError = vi.fn()
    const subscription = computed.subscribe({ next, error: onError })
    try {
      expect(() => input.set(-1)).not.toThrow()
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError.mock.calls[0]?.[0]).toBe(error)
      expect(next).not.toHaveBeenCalled()
    } finally {
      subscription.unsubscribe()
    }
  })

  test.each(['atom', 'store'])(
    'reports getter errors to a separate callback for a computed %s',
    (sourceType) => {
      const { input, getter, error } = setup()
      const source =
        sourceType === 'atom' ? createAtom(getter) : createStore(getter)
      const next = vi.fn()
      const onError = vi.fn()
      const subscription = source.subscribe(next, onError)
      try {
        input.set(-1)
        expect(onError).toHaveBeenCalledExactlyOnceWith(error)
        expect(next).not.toHaveBeenCalled()
        input.set(2)
        expect(next).toHaveBeenCalledExactlyOnceWith(4)
      } finally {
        subscription.unsubscribe()
      }
    },
  )

  test('notifies subscribers again even when a computed dependency recovers to the same value', () => {
    const { input, computed, error } = setup()
    const derived = createAtom(() => computed.get() + 1)
    const next = vi.fn()
    const subscription = derived.subscribe(next)
    try {
      try {
        input.set(-1)
      } catch (caught) {
        expect(caught).toBe(error)
      }
      input.set(1)
      expect(derived.get()).toBe(3)
      input.set(2)
      expect(next.mock.calls).toEqual([[3], [5]])
    } finally {
      subscription.unsubscribe()
    }
  })

  test('throws on every read after invalidation, until the input recovers', () => {
    const { input, computed, getter, error } = setup()
    expect(computed.get()).toBe(2)

    input.set(-1)
    expect(() => computed.get()).toThrow(error)
    expect(() => computed.get()).toThrow(error)
    expect(getter).toHaveBeenCalledTimes(2)

    input.set(2)
    expect(computed.get()).toBe(4)
  })

  test.each([-1, 1])(
    'can recover when an error handler updates an input (initial value %s)',
    (initialValue) => {
      const { input, computed, error } = setup(initialValue)
      const next = vi.fn()
      const onError = vi.fn(() => input.set(1))
      const subscription = computed.subscribe({ next, error: onError })

      try {
        if (initialValue > 0) input.set(-1)
        expect(onError).toHaveBeenCalledExactlyOnceWith(error)
        expect(next).toHaveBeenCalledExactlyOnceWith(2)
        input.set(2)
        expect(next.mock.calls).toEqual([[2], [4]])
      } finally {
        subscription.unsubscribe()
      }
    },
  )

  test('caches an initial error and notifies a new subscriber when the getter recovers', () => {
    const { input, computed, getter, error } = setup(-1)
    expect(() => computed.get()).toThrow(error)
    expect(() => computed.get()).toThrow(error)
    expect(getter).toHaveBeenCalledTimes(1)

    const next = vi.fn()
    const onError = vi.fn()
    const subscription = computed.subscribe({ next, error: onError })
    try {
      expect(onError).toHaveBeenCalledWith(error)
      expect(next).not.toHaveBeenCalled()
      input.set(1)
      expect(next).toHaveBeenCalledWith(2)
    } finally {
      subscription.unsubscribe()
    }
  })
})
