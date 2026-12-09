import { describe, expect, it, test, vi } from 'vitest'
import { render, waitFor } from '@testing-library/svelte'
import { userEvent } from '@testing-library/user-event'
import { compareShallow } from '@tanstack/store'
import TestBaseStore from './BaseStore.test.svelte'
import TestMountWrite from './MountWrite.test.svelte'
import TestObjectSelector from './ObjectSelector.test.svelte'
import TestRerender from './Render.test.svelte'
import TestValue from './Value.test.svelte'
import { mountWriteSelector, mountWriteStore } from './mountWriteStore'

const user = userEvent.setup()

describe('useSelector', () => {
  it('allows us to select state using a selector', () => {
    const { getByText } = render(TestBaseStore)
    expect(getByText('Store: 0')).toBeInTheDocument()
  })

  it('only triggers a re-render when selector state is updated', async () => {
    const { getByText } = render(TestRerender)
    expect(getByText('Store: 0')).toBeInTheDocument()
    expect(getByText('Number rendered: 1')).toBeInTheDocument()

    await user.click(getByText('Update select'))

    await waitFor(() => expect(getByText('Store: 10')).toBeInTheDocument())
    expect(getByText('Number rendered: 2')).toBeInTheDocument()

    await user.click(getByText('Update ignored'))
    expect(getByText('Number rendered: 2')).toBeInTheDocument()
  })

  it('preserves object identity for unchanged selector state', async () => {
    const { getByRole, getByText } = render(TestObjectSelector)
    expect(getByText('Number rendered: 1')).toBeInTheDocument()

    await user.click(getByRole('button', { name: 'Update ignored' }))

    expect(getByText('Number rendered: 1')).toBeInTheDocument()
  })

  it('picks up store changes made before it subscribes', async () => {
    const subscribe = vi.spyOn(mountWriteStore, 'subscribe')
    const { getByText } = render(TestMountWrite)

    await waitFor(() =>
      expect(getByText('Value: written on mount')).toBeInTheDocument(),
    )

    mountWriteStore.setState(() => ({ value: 'written later' }))

    await waitFor(() =>
      expect(getByText('Value: written later')).toBeInTheDocument(),
    )
    expect(subscribe).toHaveBeenCalledTimes(1)
    subscribe.mockRestore()
  })

  it('unsubscribes if the catch-up selection throws', () => {
    mountWriteStore.setState(() => ({ value: 'initial' }))
    const unsubscribe = vi.fn()
    const original = mountWriteStore.subscribe.bind(mountWriteStore)
    const subscribe = vi
      .spyOn(mountWriteStore, 'subscribe')
      .mockImplementation((observer, onError) => {
        const subscription = original(observer, onError)
        return {
          unsubscribe() {
            unsubscribe()
            subscription.unsubscribe()
          },
        }
      })
    const select = vi
      .spyOn(mountWriteSelector, 'select')
      .mockImplementation((value) => {
        if (value === 'written on mount') throw new Error('catch-up failed')
        return value
      })
    try {
      expect(() => render(TestMountWrite)).toThrow('catch-up failed')
      expect(unsubscribe).toHaveBeenCalledTimes(1)
    } finally {
      select.mockRestore()
      subscribe.mockRestore()
    }
  })

  it('useSelector reads writable and readonly store state', async () => {
    const { getByText } = render(TestValue)
    expect(getByText('Value: 1')).toBeInTheDocument()
    expect(getByText('Readonly: 2')).toBeInTheDocument()

    await user.click(getByText('Update'))

    await waitFor(() => expect(getByText('Value: 2')).toBeInTheDocument())
    await waitFor(() => expect(getByText('Readonly: 4')).toBeInTheDocument())
  })
})

describe('shallow', () => {
  test('should return true for shallowly equal objects', () => {
    const objA = { a: 1, b: 'hello' }
    const objB = { a: 1, b: 'hello' }
    expect(compareShallow(objA, objB)).toBe(true)
  })

  test('should return false for objects with different values', () => {
    const objA = { a: 1, b: 'hello' }
    const objB = { a: 2, b: 'world' }
    expect(compareShallow(objA, objB)).toBe(false)
  })

  test('should return false for objects with different keys', () => {
    const objA = { a: 1, b: 'hello' }
    const objB = { a: 1, c: 'world' }
    // @ts-expect-error testing invalid input
    expect(compareShallow(objA, objB)).toBe(false)
  })

  test('should return false for objects with different structures', () => {
    const objA = { a: 1, b: 'hello' }
    const objB = [1, 'hello']
    // @ts-expect-error testing invalid input
    expect(compareShallow(objA, objB)).toBe(false)
  })

  test('should return false for one object being null', () => {
    const objA = { a: 1, b: 'hello' }
    const objB = null
    expect(compareShallow(objA, objB)).toBe(false)
  })

  test('should return false for one object being undefined', () => {
    const objA = { a: 1, b: 'hello' }
    const objB = undefined
    expect(compareShallow(objA, objB)).toBe(false)
  })

  test('should return true for two null objects', () => {
    const objA = null
    const objB = null
    expect(compareShallow(objA, objB)).toBe(true)
  })

  test('should return false for objects with different types', () => {
    const objA = { a: 1, b: 'hello' }
    const objB = { a: '1', b: 'hello' }
    // @ts-expect-error testing invalid input
    expect(compareShallow(objA, objB)).toBe(false)
  })

  test('should return false for dates with different values', () => {
    const objA = new Date('2025-04-10T14:48:00')
    const objB = new Date('2025-04-10T14:58:00')
    expect(compareShallow(objA, objB)).toBe(false)
  })

  test('should return true for equal dates', () => {
    const objA = new Date('2025-02-10')
    const objB = new Date('2025-02-10')
    expect(compareShallow(objA, objB)).toBe(true)
  })
})
