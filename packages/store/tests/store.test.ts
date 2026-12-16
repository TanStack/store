import { describe, expect, test, vi } from 'vitest'
// import { Store } from '../src/index'
import { createStore } from '../src'

describe('store', () => {
  test(`should set the initial value`, () => {
    const store = createStore(0)

    expect(store.state).toEqual(0)
  })

  test(`basic subscriptions should work`, () => {
    const store = createStore(0)

    const subscription = vi.fn()

    const unsub = store.subscribe(subscription).unsubscribe

    store.setState(() => 1)

    expect(store.state).toEqual(1)
    expect(subscription).toHaveBeenCalled()

    unsub()

    store.setState(() => 2)

    expect(store.state).toEqual(2)

    expect(subscription).toHaveBeenCalledTimes(1)
  })

  test('a throwing subscriber does not defer notifications to an unrelated store update', () => {
    const locale = createStore('en')
    const search = createStore('')
    const seen: Array<string> = []
    const saveError = new Error('save failed')

    locale.subscribe(() => {
      throw saveError
    })
    locale.subscribe((value) => seen.push(`locale:${value}`))
    search.subscribe((value) => seen.push(`search:${value}`))

    try {
      locale.setState(() => 'fr')
    } catch (error) {
      expect(error).toBe(saveError)
      seen.push('caught')
    }

    search.setState(() => 'cat')
    expect(seen).toEqual(['locale:fr', 'caught', 'search:cat'])
  })

  test('a derived subscriber keeps receiving updates after catching a nested failure', () => {
    const count = createStore(0)
    const derived = createStore(() => count.state)
    const save = createStore(0)
    const seen: Array<number> = []

    save.subscribe(() => {
      throw new Error('save failed')
    })
    save.subscribe(() => count.setState(() => 2))
    derived.subscribe((value) => {
      seen.push(value)
      if (value === 1) {
        expect(() => save.setState(() => value)).toThrow('save failed')
      }
    })

    count.setState(() => 1)
    count.setState(() => 3)
    expect(seen).toEqual([1, 2, 3])
  })

  test('a subscriber can retry a failed nested update synchronously', () => {
    const trigger = createStore(0)
    const save = createStore(0)
    const seen: Array<number> = []

    save.subscribe((value) => {
      if (value === 1) throw new Error('save failed')
    })
    save.subscribe((value) => seen.push(value))
    trigger.subscribe(() => {
      expect(() => save.setState(() => 1)).toThrow('save failed')
      save.setState(() => 2)
      save.setState(() => 3)
    })

    trigger.setState(() => 1)
    expect(seen).toEqual([2, 3])
  })

  test(`setState passes previous state`, () => {
    const store = createStore(3)

    store.setState((v) => v + 1)

    expect(store.state).toEqual(4)
  })

  test('supports actions on writable stores', () => {
    const store = createStore({ count: 0 }, ({ setState }) => ({
      inc: () => setState((prev) => ({ count: prev.count + 1 })),
    }))

    expect(store.state).toEqual({ count: 0 })

    store.actions.inc()

    expect(store.state).toEqual({ count: 1 })
  })

  test('actions can read current state', () => {
    const store = createStore({ count: 1 }, ({ get, setState }) => ({
      addIfOdd: () => {
        if (get().count % 2 === 1) {
          setState((prev) => ({ count: prev.count + 1 }))
        }
      },
    }))

    store.actions.addIfOdd()
    expect(store.state).toEqual({ count: 2 })

    store.actions.addIfOdd()
    expect(store.state).toEqual({ count: 2 })
  })

  test('actions bag is stable across updates', () => {
    const store = createStore({ count: 0 }, ({ setState }) => ({
      inc: () => setState((prev) => ({ count: prev.count + 1 })),
    }))

    const actions = store.actions

    store.actions.inc()
    store.setState((prev) => ({ count: prev.count + 1 }))

    expect(store.actions).toBe(actions)
  })

  test(`updateFn acts as state transformer`, () => {
    const store = createStore('1')
    const derivedStore = createStore(() => Number(store.state))

    store.setState(() => `${derivedStore.state + 1}` as never)

    expect(derivedStore.state).toEqual(2)

    store.setState(() => `${derivedStore.state + 2}` as never)

    expect(derivedStore.state).toEqual(4)

    expect(typeof derivedStore.state).toEqual('number')
  })

  test('listeners should receive old and new values', () => {
    const store = createStore(12)
    const derivedStore = createStore<{
      prevVal: number | undefined
      currentVal: number
    }>((prev) => ({
      prevVal: prev?.currentVal,
      currentVal: store.state,
    }))
    const fn = vi.fn()
    derivedStore.subscribe(fn)
    store.setState(() => 24)
    expect(fn).toBeCalledWith({ prevVal: 12, currentVal: 24 })
  })

  test('mutable store should ignore internal no-arg updates', () => {
    const store = createStore({ pageIndex: 1 })
    const atom = (store as any).atom

    expect(atom._update()).toBe(false)
    expect(store.state).toEqual({ pageIndex: 1 })
  })
})
