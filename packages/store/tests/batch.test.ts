import { describe, expect, test } from 'vitest'
import { batch, createStore } from '../src'

describe('batch', () => {
  test('updates store immediately', () => {
    const store = createStore({ hello: 100, world: 200 })
    batch(() => {
      store.setState((state) => ({ ...state, hello: state.hello + 1 }))
      expect(store.state.hello).toBe(101)
      expect(store.state.world).toBe(200)
      store.setState((state) => ({ ...state, world: state.world + 1 }))
      expect(store.state.hello).toBe(101)
      expect(store.state.world).toBe(201)
    })

    expect(store.state.hello).toBe(101)
    expect(store.state.world).toBe(201)
  })

  test('finishes the batch and rethrows the first failure even if it is falsy', () => {
    const a = createStore(0)
    const b = createStore(0)
    const seen: Array<number> = []

    a.subscribe(() => {
      throw false
    })
    a.subscribe((value) => {
      seen.push(value)
      throw new Error('second')
    })
    b.subscribe((value) => seen.push(value))

    expect(() =>
      batch(() => {
        a.setState(() => 1)
        b.setState(() => 1)
        b.setState(() => 2)
      }),
    ).toThrow(false)
    expect(seen).toEqual([1, 2])
  })
})
