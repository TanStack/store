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

  test('finishes the batch even when the first subscriber throws undefined', () => {
    const a = createStore(0)
    const b = createStore(0)
    const seen: Array<string> = []

    a.subscribe(() => {
      throw undefined
    })
    a.subscribe((value) => {
      seen.push(`a:${value}`)
      throw new Error('second')
    })
    b.subscribe((value) => seen.push(`b:${value}`))

    try {
      batch(() => {
        a.setState(() => 1)
        b.setState(() => 1)
        b.setState(() => 2)
      })
    } catch (error) {
      expect(error).toBeUndefined()
      seen.push('caught')
    }
    expect(seen).toEqual(['a:1', 'b:2', 'caught'])
  })
})
