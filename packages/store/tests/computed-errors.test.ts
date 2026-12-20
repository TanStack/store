import { describe, expect, test, vi } from 'vitest'
import { batch, createAtom, createStore } from '../src'
import type { Atom } from '../src'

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

function setupFailingComparison(error = new Error('compare failed')) {
  const input = createAtom(0)
  const computed = createAtom(() => input.get(), {
    compare: (prev, next) => {
      if (next === 1) throw error
      return prev === next
    },
  })
  return { input, computed }
}

function retryComparison(input: Atom<number>) {
  // Invalidate the input but leave the failing value in place for the check.
  batch(() => {
    input.set(0)
    input.set(1)
  })
}

function setupFallback() {
  const { input, computed } = setupFailingComparison()
  const fallback = createAtom(() => {
    try {
      // The first write reruns this getter. Once the comparison throws,
      // only the computed dependency can trigger the retry.
      return computed.get() + input.get()
    } catch {
      return -1
    }
  })
  return { input, computed, fallback }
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

  test('a caught comparison in a read-only graph does not defer unrelated notifications', () => {
    const { input, computed } = setupFailingComparison()
    const save = createAtom(0)
    const search = createAtom(0)
    const seen: Array<string> = []
    const derived = createAtom(() => computed.get())
    expect(derived.get()).toBe(0)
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
    expect(() => derived.get()).toThrow('compare failed')
  })

  test.each([false, true])(
    'an explicit getter error during a batch signals same-value recovery (wrapped: %s)',
    (wrapped) => {
      const { input, computed, error } = setup()
      const reader = wrapped ? createAtom(() => computed.get()) : computed
      const next = vi.fn()
      reader.subscribe(next)

      batch(() => {
        input.set(-1)
        expect(() => reader.get()).toThrow(error)
        input.set(1)
      })
      expect(next).toHaveBeenCalledExactlyOnceWith(2)
    },
  )

  test.each([false, true])(
    'only subscribers that saw a transient comparison failure receive same-value recovery (wrapped: %s)',
    (wrapped) => {
      const { input, computed } = setupFailingComparison()
      const reader = wrapped ? createAtom(() => computed.get()) : computed
      const next = vi.fn()
      const late = vi.fn()
      const onError = vi.fn()
      reader.subscribe(next)
      batch(() => {
        input.set(1)
        expect(() => reader.get()).toThrow('compare failed')
        reader.subscribe({ next: late, error: onError })
        input.set(0)
      })
      expect(next).not.toHaveBeenCalled()
      expect(onError).toHaveBeenCalledTimes(1)
      expect(late).toHaveBeenCalledExactlyOnceWith(0)
      expect(reader.get()).toBe(0)
      input.set(2)
      expect(next).toHaveBeenCalledExactlyOnceWith(2)
    },
  )

  test.each([false, true])(
    'a subscription survives an initial comparison failure (earlier subscriber threw: %s)',
    (earlierFailure) => {
      const { input, computed } = setupFailingComparison()
      const trigger = createAtom(0)
      const next = vi.fn()
      const onError = vi.fn()
      computed.get()
      input.set(1)
      if (earlierFailure) {
        trigger.subscribe(() => {
          throw new Error('first')
        })
      }
      trigger.subscribe(() => {
        expect(() => computed.get()).toThrow('compare failed')
        computed.subscribe({ next, error: onError })
      })

      if (earlierFailure) expect(() => trigger.set(1)).toThrow('first')
      else trigger.set(1)
      expect(onError).toHaveBeenCalledTimes(1)
      input.set(2)
      input.set(3)
      expect(next.mock.calls).toEqual([[2], [3]])
    },
  )

  test.each([false, true])(
    'a subscription survives a throwing compare accessor (already subscribed: %s)',
    (subscribed) => {
      const input = createAtom(0)
      const error = new Error('compare unavailable')
      let fail = false
      const computed = createAtom(() => input.get(), {
        get compare() {
          if (fail) throw error
          return Object.is
        },
      })
      const next = vi.fn()
      const onError = vi.fn()
      expect(computed.get()).toBe(0)
      if (subscribed) computed.subscribe({ next, error: onError })

      fail = true
      if (subscribed) {
        expect(() => input.set(1)).toThrow(error)
        expect(onError).not.toHaveBeenCalled()
      } else {
        input.set(1)
        computed.subscribe({ next, error: onError })
        expect(onError).toHaveBeenCalledExactlyOnceWith(error)
      }
      fail = false
      if (!subscribed) expect(computed.get()).toBe(1)
      input.set(2)
      expect(next).toHaveBeenCalledExactlyOnceWith(2)
    },
  )

  test('an unrelated failed comparison does not redirect a getter error to a nested writer', () => {
    const { input, computed, error } = setup()
    // Even the same thrown value can come from two independent reads.
    const other = setupFailingComparison(error)
    const trigger = createAtom(0)
    const seen: Array<unknown> = []
    other.computed.subscribe({})
    computed.subscribe({
      error(e) {
        seen.push(e)
        other.input.set(2)
      },
    })
    trigger.subscribe(() => {
      throw new Error('first')
    })
    trigger.subscribe(() => {
      expect(() => other.computed.get()).toThrow(error)
      input.set(-1)
      seen.push('returned')
    })

    expect(() => {
      batch(() => {
        trigger.set(1)
        // The nested write checks this getter before the other comparison.
        input.set(2)
        other.input.set(1)
      })
    }).toThrow('first')
    expect(seen).toEqual([error, 'returned'])
  })

  test.each(['direct', 'nested', 'cleanup', 'throwing fallback'])(
    'a getter can recover after catching a failed comparison (%s)',
    (mode) => {
      const error = new Error('shared')
      const { input, computed } = setupFailingComparison(error)
      const save = createAtom(0)
      const refresh = createAtom(0)
      const source =
        mode === 'nested' ? createAtom(() => computed.get()) : computed
      const other = createAtom(() => {
        throw error
      })
      const cleanup = createAtom(() => {
        try {
          return source.get()
        } catch {
          return 0
        }
      })
      const derived = createAtom(() => {
        refresh.get()
        try {
          return source.get()
        } catch {
          // A separate getter can throw the very same error object.
          return mode === 'throwing fallback' ? other.get() : -1
        } finally {
          // Finish a cached read of the same failure before the outer getter.
          if (mode === 'cleanup') cleanup.get()
        }
      })
      const next = vi.fn()
      const onError = vi.fn()
      save.subscribe(() => {
        throw new Error('save failed')
      })
      derived.subscribe({ next, error: onError })

      expect(() => {
        batch(() => {
          save.set(1)
          input.set(1)
          // Recompute derived so its getter can catch the comparison.
          refresh.set(1)
        })
      }).toThrow('save failed')
      const throwing = mode === 'throwing fallback'
      if (throwing) expect(onError.mock.calls[0]?.[0]).toBe(error)
      else expect(next).toHaveBeenCalledExactlyOnceWith(-1)

      // Fail again without forcing the outer getter to recompute.
      retryComparison(input)
      input.set(0)
      input.set(2)
      expect(onError).toHaveBeenCalledTimes(throwing ? 2 : 0)
      expect(next.mock.calls).toEqual(throwing ? [[0], [2]] : [[-1], [0], [2]])
    },
  )

  test('a cached read in a different fallback cannot take over a retry', () => {
    const { input, computed, fallback } = setupFallback()
    const enabled = createAtom(true)
    const other = createAtom(() => {
      try {
        return computed.get()
      } catch {
        return -2
      }
    })
    const selected = createAtom(() =>
      enabled.get() ? fallback.get() : other.get(),
    )
    const next = vi.fn()
    selected.subscribe(next)
    expect(other.get()).toBe(0)
    input.set(1)
    enabled.set(false)
    expect(() => retryComparison(input)).toThrow('compare failed')
    input.set(2)
    expect(next.mock.calls).toEqual([[-1], [-2], [2]])
  })

  test('a comparison can catch a failed dependency read through a retry', () => {
    const { input, computed } = setupFailingComparison()
    const refresh = createAtom(0)
    const reader = createAtom(() => refresh.get(), {
      compare(prev, next) {
        try {
          computed.get()
        } catch {
          return true
        }
        return prev === next
      },
    })
    const next = vi.fn()
    reader.subscribe(next)
    refresh.set(1)
    batch(() => {
      input.set(1)
      refresh.set(2)
    })
    retryComparison(input)
    input.set(2)
    expect(next.mock.calls).toEqual([[1], [2]])
  })

  test.each(['direct', 'nested'])(
    'a failed comparison during a %s update never exposes a stale value',
    (mode) => {
      const { input, computed } = setupFailingComparison()
      const seen: Array<[number, number]> = []
      // Check the computed dependency before the next observer reads it.
      const derived =
        mode === 'direct' ? computed : createAtom(() => computed.get())
      derived.subscribe({})
      input.subscribe((value) => seen.push([value, derived.get()]))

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
    input.subscribe((value) => {
      seen.push(`input:${value}`)
      if (value === 1) computed.get()
    })

    expect(() => input.set(1)).toThrow('subscriber failed')
    expect(seen).toEqual(['input:1'])
    expect(() => computed.get()).toThrow('compare failed')
    input.set(2)
    expect(seen).toEqual(['input:1', 'computed:2', 'input:2'])
  })

  test('a comparison after a getter error is reported to its writer only', () => {
    const input = createAtom(0)
    const search = createAtom(0)
    const computed = createAtom(
      () => {
        const value = input.get()
        if (value < 0) throw new Error('getter')
        return value
      },
      {
        compare(prev, next) {
          if (next === 1) throw new Error('comparison')
          return prev === next
        },
      },
    )
    const next = vi.fn()
    const onError = vi.fn()
    computed.subscribe({ next, error: onError })
    search.subscribe(() => {})

    input.set(-1)
    expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('getter'))
    expect(() => input.set(1)).toThrow('comparison')
    search.set(1)
    expect(onError).toHaveBeenCalledTimes(1)
    input.set(2)
    expect(next).toHaveBeenCalledExactlyOnceWith(2)
  })

  test('a cached read cannot silence the next comparison error', () => {
    const { input, computed, fallback } = setupFallback()
    const first = fallback.subscribe({})
    const derived = createAtom(() => computed.get())
    const next = vi.fn()
    derived.subscribe(next)

    input.set(1)
    expect(fallback.get()).toBe(-1)
    first.unsubscribe()
    expect(() => retryComparison(input)).toThrow('compare failed')
    input.set(2)
    expect(next).toHaveBeenCalledExactlyOnceWith(2)
  })

  test.each(['separate', 'shared', 'inline', 'fallback first', 'strict first'])(
    'a fallback cannot hide a new comparison failure from a strict read (%s)',
    (mode) => {
      const input = createAtom(0)
      const refresh = createAtom(0)
      const enabled = createAtom(true)
      const trigger = createAtom(0)
      const computed = createAtom(() => input.get(), {
        compare(prev, next) {
          if (next < 0) throw new Error(`invalid: ${next}`)
          return prev === next
        },
      })
      const strict = createAtom(() => computed.get())
      const source = mode === 'shared' || mode === 'inline' ? strict : computed
      const fallback = createAtom(() => {
        refresh.get()
        if (mode === 'inline' && !enabled.get()) return source.get()
        try {
          return source.get()
        } catch {
          return -1
        }
      })
      const selected =
        mode === 'inline'
          ? fallback
          : createAtom(() => {
              if (enabled.get()) return fallback.get()
              // Both branches can stay subscribed to the same failing input.
              if (mode === 'fallback first') fallback.get()
              try {
                return strict.get()
              } finally {
                if (mode === 'strict first') fallback.get()
              }
            })
      const next = vi.fn()
      const onError = vi.fn()
      selected.subscribe({ next, error: onError })
      expect(strict.get()).toBe(0)
      batch(() => {
        input.set(-1)
        refresh.set(1)
      })
      expect(next).toHaveBeenCalledExactlyOnceWith(-1)

      enabled.set(false)
      expect(() => selected.get()).toThrow('invalid: -1')
      trigger.subscribe(() => {
        expect(() => input.set(-2)).toThrow('invalid: -2')
        input.set(3)
      })
      trigger.set(1)
      expect(next.mock.calls).toEqual([[-1], [3]])
      expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('invalid: -1'))
    },
  )

  test('switching back to the fallback before a retry keeps the failure handled', () => {
    const { input, computed, fallback } = setupFallback()
    const strict = createAtom(false)
    const selected = createAtom(() => {
      const value = fallback.get()
      return strict.get() ? computed.get() : value
    })
    const next = vi.fn()
    selected.subscribe(next)
    input.set(1)
    strict.set(true)
    expect(() => selected.get()).toThrow('compare failed')
    strict.set(false)

    retryComparison(input)
    input.set(2)
    expect(next.mock.calls).toEqual([[-1], [-1], [4]])
  })

  test.each(['successful', 'different error', 'same error'])(
    'a read in finally cannot hide the next comparison failure (%s)',
    (cleanup) => {
      const error = new Error('invalid')
      const { input, computed } = setupFailingComparison(error)
      const other = setupFailingComparison(
        cleanup === 'same error' ? error : new Error('other'),
      )
      const mode = createAtom('initial')
      const selected = createAtom(() => {
        const fallback = mode.get() === 'fallback'
        try {
          return computed.get()
        } catch (e) {
          if (!fallback) throw e
          return -1
        } finally {
          try {
            other.computed.get()
          } catch {
            // This dependency has its own fallback.
          }
        }
      })
      const next = vi.fn()
      selected.subscribe(next)
      batch(() => {
        input.set(1)
        if (cleanup !== 'successful') other.input.set(1)
        mode.set('fallback')
      })
      expect(selected.get()).toBe(-1)
      mode.set('strict')
      expect(() => selected.get()).toThrow(error)

      const trigger = createAtom(0)
      trigger.subscribe(() => {
        if (cleanup === 'different error') retryComparison(other.input)
        if (cleanup === 'same error') {
          expect(() => retryComparison(other.input)).toThrow(error)
        }
        expect(() => retryComparison(input)).toThrow(error)
        input.set(2)
      })
      trigger.set(1)
      expect(next.mock.calls).toEqual([[-1], [2]])
    },
  )

  test.each([0, 2])(
    'a nested writer can retry with %i before a fallback is delivered',
    (retry) => {
      const { input, computed } = setupFailingComparison()
      const trigger = createAtom(0)
      const derived = createAtom(() => {
        try {
          return computed.get()
        } catch {
          return -1
        }
      })
      const next = vi.fn()
      derived.subscribe(next)
      trigger.subscribe(() => {
        expect(() => input.set(1)).toThrow('compare failed')
        input.set(retry)
      })

      trigger.set(1)
      expect(next.mock.calls).toEqual(retry === 0 ? [] : [[retry]])
    },
  )

  test.each([false, true])(
    'each invalid nested write throws before a valid retry (wrapped: %s)',
    (wrapped) => {
      const input = createAtom(0)
      const trigger = createAtom(0)
      const first = new Error('first comparison')
      const second = wrapped ? first : new Error('second comparison')
      const computed = createAtom(() => input.get(), {
        compare(prev, next) {
          if (next === 1) throw first
          if (next === 2) throw second
          return prev === next
        },
      })
      const reader = wrapped ? createAtom(() => computed.get()) : computed
      const next = vi.fn()
      const onError = vi.fn()
      reader.subscribe({ next, error: onError })
      const caught: Array<unknown> = []
      trigger.subscribe(() => {
        throw new Error('save failed')
      })
      trigger.subscribe(() => {
        for (const value of [1, 2, 3]) {
          try {
            input.set(value)
          } catch (error) {
            caught.push(error)
          }
        }
      })

      expect(() => trigger.set(1)).toThrow('save failed')
      expect(caught).toHaveLength(2)
      expect(caught[0]).toBe(first)
      expect(caught[1]).toBe(second)
      expect(onError).not.toHaveBeenCalled()
      expect(next).toHaveBeenCalledExactlyOnceWith(3)
    },
  )

  test('a retry checks only dependencies the getter still uses', () => {
    const enabled = createAtom(true)
    const input = createAtom(0)
    const trigger = createAtom(0)
    const computed = createAtom(() => input.get(), {
      compare() {
        throw new Error('compare failed')
      },
    })
    const selected = createAtom(() => (enabled.get() ? computed.get() : -1))
    const next = vi.fn()
    selected.subscribe(next)
    trigger.subscribe(() => {
      expect(() => input.set(1)).toThrow('compare failed')
      batch(() => {
        enabled.set(false)
        input.set(2)
      })
    })

    trigger.set(1)
    expect(next).toHaveBeenCalledExactlyOnceWith(-1)
  })

  test.each([false, true])(
    'an observer can correct a comparison failure when the batch already threw (read: %s)',
    (read) => {
      const error = new Error('comparison')
      const { input, computed } = setupFailingComparison(error)
      const next = vi.fn()
      const onError = vi.fn(() => input.set(3))
      computed.subscribe({ next, error: onError })

      expect(() => {
        batch(() => {
          if (read) {
            input.set(2)
            expect(computed.get()).toBe(2)
          }
          input.set(1)
          throw new Error('save')
        })
      }).toThrow('save')
      expect(onError).toHaveBeenCalledExactlyOnceWith(error)
      expect(next).toHaveBeenCalledExactlyOnceWith(3)
      expect(computed.get()).toBe(3)
    },
  )

  test('a read during a batch cannot hide a later comparison failure', () => {
    const { input, computed } = setupFailingComparison()
    const next = vi.fn()
    const onError = vi.fn()
    computed.subscribe({ next, error: onError })

    expect(() => {
      batch(() => {
        input.set(2)
        expect(computed.get()).toBe(2)
        input.set(1)
      })
    }).toThrow('compare failed')
    expect(onError).not.toHaveBeenCalled()
    expect(() => computed.get()).toThrow('compare failed')
    input.set(3)
    expect(next).toHaveBeenCalledExactlyOnceWith(3)
  })

  test('an interrupted getter stays subscribed to the input that can recover it', () => {
    const save = createAtom(0)
    const { input, computed } = setupFailingComparison()
    const derived = createAtom(() => computed.get())
    const total = createAtom(() => derived.get() + input.get())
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
