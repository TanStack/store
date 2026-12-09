import {
  Component,
  StrictMode,
  Suspense,
  startTransition,
  use,
  useState,
} from 'react'
import {
  act,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { describe, expect, it, test, vi } from 'vitest'
import { createAtom, createStore } from '@tanstack/store'
import {
  _useStore,
  compareShallow,
  createStoreContext,
  useAtom,
  useCreateAtom,
  useCreateStore,
  useSelector,
  useStore,
} from '../src/index'
import type { ReactNode } from 'react'

const user = userEvent.setup()

describe('atom hooks', () => {
  it('useCreateAtom creates a stable atom instance across rerenders', () => {
    const { result, rerender } = renderHook(() => useCreateAtom(0))
    const atom = result.current

    act(() => {
      atom.set(1)
    })

    rerender()

    expect(result.current).toBe(atom)
    expect(result.current.get()).toBe(1)
  })

  it('useSelector reads mutable atom state and rerenders when updated', async () => {
    const atom = createAtom(0)

    function Comp() {
      const value = useSelector(atom)

      return (
        <div>
          <p>Value: {value}</p>
          <button type="button" onClick={() => atom.set((prev) => prev + 1)}>
            Update
          </button>
        </div>
      )
    }

    const { getByText } = render(<Comp />)

    expect(getByText('Value: 0')).toBeInTheDocument()

    await user.click(getByText('Update'))

    await waitFor(() => expect(getByText('Value: 1')).toBeInTheDocument())
  })

  it('useSelector reads readonly atom state', async () => {
    const countAtom = createAtom(1)
    const doubledAtom = createAtom(() => countAtom.get() * 2)

    function Comp() {
      const value = useSelector(doubledAtom)

      return (
        <div>
          <p>Value: {value}</p>
          <button
            type="button"
            onClick={() => countAtom.set((prev) => prev + 1)}
          >
            Update
          </button>
        </div>
      )
    }

    const { getByText } = render(<Comp />)

    expect(getByText('Value: 2')).toBeInTheDocument()

    await user.click(getByText('Update'))

    await waitFor(() => expect(getByText('Value: 4')).toBeInTheDocument())
  })

  it('useSelector still accepts a callback-only source', () => {
    const atom = createAtom(0)
    const source = {
      get: atom.get,
      subscribe: (listener: (value: number) => void) =>
        atom.subscribe((value) => listener(value)),
    }
    const { result } = renderHook(() => useSelector(source))

    expect(result.current).toBe(0)
    act(() => atom.set(1))
    expect(result.current).toBe(1)
  })

  it('notifies the error boundary when a mounted computed selector starts throwing', () => {
    const input = createAtom(1)
    const computed = createAtom(() => {
      const value = input.get()
      if (value < 0) throw new Error('negative input')
      return value
    })

    class Boundary extends Component<{ children: ReactNode }> {
      state = { message: null as string | null }

      static getDerivedStateFromError(error: Error) {
        return { message: error.message }
      }

      render() {
        return this.state.message ?? this.props.children
      }
    }

    function Selected() {
      return <p>Value: {useSelector(computed)}</p>
    }

    const { getByText, queryByText } = render(
      <Boundary>
        <Selected />
      </Boundary>,
      { onCaughtError: () => {} },
    )
    expect(getByText('Value: 1')).toBeInTheDocument()

    act(() => input.set(-1))

    expect(getByText('negative input')).toBeInTheDocument()
    expect(queryByText('Value: 1')).not.toBeInTheDocument()
  })

  it('useSelector respects custom compare', async () => {
    const atom = createAtom({
      select: 0,
      ignored: 1,
    })
    const renderSpy = vi.fn()

    function Comp() {
      const value = useSelector(atom, undefined, {
        compare: (prev, next) => prev.select === next.select,
      })
      renderSpy()

      return (
        <div>
          <p>Renders: {renderSpy.mock.calls.length}</p>
          <p>Value: {value.select}</p>
          <button
            type="button"
            onClick={() =>
              atom.set((prev) => ({
                ...prev,
                ignored: prev.ignored + 1,
              }))
            }
          >
            Update ignored
          </button>
          <button
            type="button"
            onClick={() =>
              atom.set((prev) => ({
                ...prev,
                select: prev.select + 1,
              }))
            }
          >
            Update select
          </button>
        </div>
      )
    }

    const { getByText } = render(<Comp />)

    expect(getByText('Renders: 1')).toBeInTheDocument()
    expect(getByText('Value: 0')).toBeInTheDocument()

    await user.click(getByText('Update ignored'))
    expect(getByText('Renders: 1')).toBeInTheDocument()

    await user.click(getByText('Update select'))

    await waitFor(() => expect(getByText('Value: 1')).toBeInTheDocument())
    expect(getByText('Renders: 2')).toBeInTheDocument()
  })

  it('useSelector keeps the committed selector active while a selector change suspends', async () => {
    const atom = createAtom({ a: 0, b: 0 })
    const never = new Promise<never>(() => {})

    const selectA = (state: { a: number; b: number }) => state.a
    const selectB = vi.fn((state: { a: number; b: number }) => state.b)

    function Value({ mode }: { mode: 'a' | 'b' }) {
      const value = useSelector(atom, mode === 'a' ? selectA : selectB)

      // Suspend only after useSelector has rendered with the pending selector.
      if (mode === 'b') {
        use(never)
      }

      return <output data-testid="value">A:{value}</output>
    }

    function Comp() {
      const [mode, setMode] = useState<'a' | 'b'>('a')

      return (
        <>
          <button
            type="button"
            onClick={() => startTransition(() => setMode('b'))}
          >
            Switch
          </button>
          <Suspense fallback={<p>Loading</p>}>
            <Value mode={mode} />
          </Suspense>
        </>
      )
    }

    const { getByRole, getByTestId } = render(<Comp />)

    expect(getByTestId('value')).toHaveTextContent('A:0')

    fireEvent.click(getByRole('button', { name: 'Switch' }))

    // The transition reached selectB but did not commit because it suspended.
    await waitFor(() => expect(selectB).toHaveBeenCalled())
    expect(getByTestId('value')).toHaveTextContent('A:0')

    // Emulate a change to the atom while the transition is suspended.
    act(() => {
      atom.set({ a: 1, b: 0 })
    })

    // The committed selectA subscription must observe the synchronous update.
    expect(getByTestId('value')).toHaveTextContent('A:1')
  })

  it('useAtom returns the current value and setter', () => {
    const atom = createAtom(0)
    const { result } = renderHook(() => useAtom(atom))

    expect(result.current[0]).toBe(0)

    act(() => {
      result.current[1]((prev) => prev + 5)
    })

    expect(result.current[0]).toBe(5)
  })
})

describe('store contexts', () => {
  it('provides bundled writable atoms and stores', async () => {
    const countAtom = createAtom(0)
    const totalStore = createStore({ count: 0 })
    const { StoreProvider, useStoreContext } = createStoreContext<{
      countAtom: typeof countAtom
      totalStore: typeof totalStore
    }>()

    function Comp() {
      const { countAtom: currentAtom, totalStore: currentStore } =
        useStoreContext()
      const value = useSelector(currentAtom)
      const total = useSelector(currentStore, (state) => state.count)

      return (
        <div>
          <p>Value: {value}</p>
          <p>Total: {total}</p>
          <button
            type="button"
            onClick={() => currentAtom.set((prev) => prev + 1)}
          >
            Update
          </button>
          <button
            type="button"
            onClick={() =>
              currentStore.setState((state) => ({
                ...state,
                count: state.count + 1,
              }))
            }
          >
            Update total
          </button>
        </div>
      )
    }

    const { getByText } = render(
      <StoreProvider value={{ countAtom, totalStore }}>
        <Comp />
      </StoreProvider>,
    )

    expect(getByText('Value: 0')).toBeInTheDocument()
    expect(getByText('Total: 0')).toBeInTheDocument()

    await user.click(getByText('Update'))
    await user.click(getByText('Update total'))

    await waitFor(() => expect(getByText('Value: 1')).toBeInTheDocument())
    await waitFor(() => expect(getByText('Total: 1')).toBeInTheDocument())
  })

  it('supports readonly atoms and stores in the same context', async () => {
    const baseAtom = createAtom(1)
    const readonlyAtom = createAtom(() => baseAtom.get() * 2)
    const baseStore = createStore(1)
    const readonlyStore = createStore(() => ({ value: baseStore.state * 2 }))
    const { StoreProvider, useStoreContext } = createStoreContext<{
      readonlyAtom: typeof readonlyAtom
      readonlyStore: typeof readonlyStore
    }>()

    function Comp() {
      const { readonlyAtom: currentAtom, readonlyStore: currentStore } =
        useStoreContext()
      const atomValue = useSelector(currentAtom)
      const storeValue = useSelector(currentStore, (state) => state.value)

      return (
        <div>
          <p>Atom: {atomValue}</p>
          <p>Store: {storeValue}</p>
        </div>
      )
    }

    const { getByText } = render(
      <StoreProvider value={{ readonlyAtom, readonlyStore }}>
        <Comp />
      </StoreProvider>,
    )

    expect(getByText('Atom: 2')).toBeInTheDocument()
    expect(getByText('Store: 2')).toBeInTheDocument()

    act(() => {
      baseAtom.set((prev) => prev + 1)
      baseStore.setState((prev) => prev + 1)
    })

    await waitFor(() => expect(getByText('Atom: 4')).toBeInTheDocument())
    await waitFor(() => expect(getByText('Store: 4')).toBeInTheDocument())
  })

  it('works with useAtom against contextual atoms', async () => {
    const countAtom = createAtom(0)
    const { StoreProvider, useStoreContext } = createStoreContext<{
      countAtom: typeof countAtom
    }>()

    function Comp() {
      const { countAtom: atom } = useStoreContext()
      const [value, setValue] = useAtom(atom)

      return (
        <div>
          <p>Value: {value}</p>
          <button type="button" onClick={() => setValue((prev) => prev + 5)}>
            Add 5
          </button>
        </div>
      )
    }

    const { getByText } = render(
      <StoreProvider value={{ countAtom }}>
        <Comp />
      </StoreProvider>,
    )

    await user.click(getByText('Add 5'))

    await waitFor(() => expect(getByText('Value: 5')).toBeInTheDocument())
  })

  it('throws a clear error when a store provider is missing', () => {
    const { useStoreContext } = createStoreContext<{ countAtom: number }>()

    function Comp() {
      useStoreContext()
      return null
    }

    expect(() => render(<Comp />)).toThrowError(
      'Missing StoreProvider for StoreContext',
    )
  })

  it('nested providers override parent values', async () => {
    const outerAtom = createAtom(1)
    const innerAtom = createAtom(5)
    const { StoreProvider, useStoreContext } = createStoreContext<{
      countAtom: typeof outerAtom
    }>()

    function Value() {
      const { countAtom: atom } = useStoreContext()
      const value = useSelector(atom)

      return <p>Value: {value}</p>
    }

    const { getAllByText } = render(
      <StoreProvider value={{ countAtom: outerAtom }}>
        <Value />
        <StoreProvider value={{ countAtom: innerAtom }}>
          <Value />
        </StoreProvider>
      </StoreProvider>,
    )

    expect(getAllByText(/Value:/).map((node) => node.textContent)).toEqual([
      'Value: 1',
      'Value: 5',
    ])

    act(() => {
      innerAtom.set(7)
    })

    await waitFor(() =>
      expect(getAllByText(/Value:/).map((node) => node.textContent)).toEqual([
        'Value: 1',
        'Value: 7',
      ]),
    )
  })
})

describe('store hooks', () => {
  it('useCreateStore creates a stable store instance across rerenders', () => {
    const { result, rerender } = renderHook(() => useCreateStore(0))
    const store = result.current

    act(() => {
      store.setState((prev) => prev + 1)
    })

    rerender()

    expect(result.current).toBe(store)
    expect(result.current.state).toBe(1)
  })

  it('useCreateStore supports actions and keeps them stable', () => {
    const { result, rerender } = renderHook(() =>
      useCreateStore({ count: 0 }, ({ get, setState }) => ({
        inc: () => setState((prev) => ({ count: prev.count + 1 })),
        current: () => get().count,
      })),
    )
    const store = result.current
    const actions = store.actions

    act(() => {
      store.actions.inc()
    })

    rerender()

    expect(result.current).toBe(store)
    expect(result.current.actions).toBe(actions)
    expect(result.current.actions.current()).toBe(1)
  })

  it('useSelector allows us to select state using a selector', () => {
    const store = createStore({
      select: 0,
      ignored: 1,
    })

    function Comp() {
      const storeVal = useSelector(store, (state) => state.select)

      return <p>Store: {storeVal}</p>
    }

    const { getByText } = render(<Comp />)
    expect(getByText('Store: 0')).toBeInTheDocument()
  })

  it('useSelector reads writable and readonly store state', async () => {
    const baseStore = createStore(1)
    const readonlyStore = createStore(() => ({ value: baseStore.state * 2 }))

    function Comp() {
      const value = useSelector(baseStore)
      const readonlyValue = useSelector(readonlyStore)

      return (
        <div>
          <p>Value: {value}</p>
          <p>Readonly: {readonlyValue.value}</p>
          <button
            type="button"
            onClick={() => baseStore.setState((prev) => prev + 1)}
          >
            Update
          </button>
        </div>
      )
    }

    const { getByText } = render(<Comp />)

    expect(getByText('Value: 1')).toBeInTheDocument()
    expect(getByText('Readonly: 2')).toBeInTheDocument()

    await user.click(getByText('Update'))

    await waitFor(() => expect(getByText('Value: 2')).toBeInTheDocument())
    await waitFor(() => expect(getByText('Readonly: 4')).toBeInTheDocument())
  })

  it('useSelector only triggers a re-render when selector state is updated', async () => {
    const store = createStore({
      select: 0,
      ignored: 1,
    })

    const renderSpy = vi.fn()
    function Comp() {
      const storeVal = useSelector(store, (state) => state.select)
      renderSpy()

      return (
        <div>
          <p>Number rendered: {renderSpy.mock.calls.length}</p>
          <p>Store: {storeVal}</p>
          <button
            type="button"
            onClick={() =>
              store.setState((v) => ({
                ...v,
                select: 10,
              }))
            }
          >
            Update select
          </button>
          <button
            type="button"
            onClick={() =>
              store.setState((v) => ({
                ...v,
                ignored: 10,
              }))
            }
          >
            Update ignored
          </button>
        </div>
      )
    }

    const { getByText } = render(<Comp />)
    expect(getByText('Store: 0')).toBeInTheDocument()
    expect(getByText('Number rendered: 1')).toBeInTheDocument()

    await user.click(getByText('Update select'))

    await waitFor(() => expect(getByText('Store: 10')).toBeInTheDocument())
    expect(getByText('Number rendered: 2')).toBeInTheDocument()

    await user.click(getByText('Update ignored'))
    expect(getByText('Number rendered: 2')).toBeInTheDocument()
  })

  it('useSelector allows specifying a custom equality function', async () => {
    const store = createStore({
      array: [
        { select: 0, ignore: 1 },
        { select: 0, ignore: 1 },
      ],
    })

    function deepEqual<T>(objA: T, objB: T) {
      return JSON.stringify(objA) === JSON.stringify(objB)
    }

    const renderSpy = vi.fn()
    function Comp() {
      const storeVal = useSelector(
        store,
        (state) => state.array.map(({ ignore, ...rest }) => rest),
        { compare: deepEqual },
      )
      renderSpy()

      const value = storeVal
        .map((item) => item.select)
        .reduce((total, num) => total + num, 0)

      return (
        <div>
          <p>Number rendered: {renderSpy.mock.calls.length}</p>
          <p>Store: {value}</p>
          <button
            type="button"
            onClick={() =>
              store.setState((v) => ({
                array: v.array.map((item) => ({
                  ...item,
                  select: item.select + 5,
                })),
              }))
            }
          >
            Update select
          </button>
          <button
            type="button"
            onClick={() =>
              store.setState((v) => ({
                array: v.array.map((item) => ({
                  ...item,
                  ignore: item.ignore + 2,
                })),
              }))
            }
          >
            Update ignored
          </button>
        </div>
      )
    }

    const { getByText } = render(<Comp />)
    expect(getByText('Store: 0')).toBeInTheDocument()
    expect(getByText('Number rendered: 1')).toBeInTheDocument()

    await user.click(getByText('Update select'))

    await waitFor(() => expect(getByText('Store: 10')).toBeInTheDocument())
    expect(getByText('Number rendered: 2')).toBeInTheDocument()

    await user.click(getByText('Update ignored'))
    expect(getByText('Number rendered: 2')).toBeInTheDocument()
  })

  it('useSelector works with mounted derived stores', async () => {
    const store = createStore(0)
    const derived = createStore(() => ({ val: store.state * 2 }))

    function Comp() {
      const derivedVal = useSelector(derived, (state) => state.val)

      return (
        <div>
          <p>Derived: {derivedVal}</p>
          <button type="button" onClick={() => store.setState((v) => v + 1)}>
            Update select
          </button>
        </div>
      )
    }

    const { getByText } = render(<Comp />)
    expect(getByText('Derived: 0')).toBeInTheDocument()

    await user.click(getByText('Update select'))

    await waitFor(() => expect(getByText('Derived: 2')).toBeInTheDocument())
  })
})

describe('useSelector selection memo', () => {
  type State = { a: number; b: number }

  it.each<[unknown, unknown]>([
    [undefined, false],
    [null, 0],
    [false, null],
    [0, undefined],
  ])('caches a %s snapshot with a %s selection', (snapshot, selected) => {
    const atom = createAtom(snapshot)
    const selector = vi.fn((_snapshot: unknown) => selected)
    const compare = vi.fn(Object.is)
    const { result, rerender } = renderHook(() =>
      useSelector(atom, selector, { compare }),
    )

    expect(result.current).toBe(selected)
    expect(selector).toHaveBeenCalledTimes(1)
    expect(selector).toHaveBeenCalledWith(snapshot)
    expect(compare).not.toHaveBeenCalled()

    rerender()

    expect(result.current).toBe(selected)
    expect(selector).toHaveBeenCalledTimes(1)
    expect(compare).not.toHaveBeenCalled()
  })

  it('recomputes when the source changes from positive zero to negative zero', () => {
    const source = createAtom(0)
    const { result } = renderHook(() => useSelector(source, (n) => 1 / n))

    expect(result.current).toBe(Infinity)
    act(() => source.set(-0))
    expect(result.current).toBe(-Infinity)
  })

  it('seeds new selectors from the last committed selection', async () => {
    const source = createAtom({ id: 1 })
    const never = new Promise<never>(() => {})
    const selectPending = vi.fn((value: { id: number }) => ({
      ...value,
      text: 'pending',
    }))
    const sameId = (a: { id: number }, b: { id: number }) => a.id === b.id

    function Selected({
      pending,
      version,
    }: {
      pending: boolean
      version: number
    }) {
      const selection = useSelector(
        source,
        pending ? selectPending : (value) => ({ ...value, text: 'committed' }),
        { compare: pending ? Object.is : sameId },
      )
      if (pending) use(never)
      return (
        <output data-testid="selection">
          {version}:{selection.text}
        </output>
      )
    }

    function App() {
      const [view, setView] = useState({ pending: false, version: 0 })
      return (
        <>
          <button
            type="button"
            onClick={() =>
              startTransition(() => setView({ pending: true, version: 0 }))
            }
          >
            Start
          </button>
          <button
            type="button"
            onClick={() => setView({ pending: false, version: 1 })}
          >
            Cancel
          </button>
          <Suspense fallback={<p>Loading</p>}>
            <Selected {...view} />
          </Suspense>
        </>
      )
    }

    const { getByRole, getByTestId } = render(<App />)
    expect(getByTestId('selection')).toHaveTextContent('0:committed')
    await act(() => {
      fireEvent.click(getByRole('button', { name: 'Start' }))
    })
    expect(selectPending).toHaveBeenCalled()
    fireEvent.click(getByRole('button', { name: 'Cancel' }))
    expect(getByTestId('selection')).toHaveTextContent('1:committed')
  })

  it('keeps object selections stable for a NaN snapshot', () => {
    const source = createAtom(NaN)
    const select = vi.fn((value: number) => ({ value }))
    const { result, rerender } = renderHook(() => useSelector(source, select))
    const selection = result.current

    rerender()
    expect(result.current).toBe(selection)
    expect(select).toHaveBeenCalledTimes(1)
  })

  it('compares a cached undefined selection when the selector or comparator changes', () => {
    type Selected = boolean | undefined
    type Props = {
      selector: (snapshot: number) => Selected
      compare: (a: Selected, b: Selected) => boolean
    }
    const atom = createAtom(0)
    const selectUndefined = vi.fn((_snapshot: number): Selected => undefined)
    const selectFalse = vi.fn((_snapshot: number): Selected => false)
    const equal = vi.fn((_a: Selected, _b: Selected) => true)
    const strict = vi.fn((a: Selected, b: Selected) => a === b)
    const { result, rerender } = renderHook(
      ({ selector, compare }: Props) =>
        useSelector(atom, selector, { compare }),
      { initialProps: { selector: selectUndefined, compare: equal } },
    )

    expect(result.current).toBeUndefined()
    expect(equal).not.toHaveBeenCalled()

    rerender({ selector: selectFalse, compare: equal })

    expect(selectFalse).toHaveBeenCalledWith(0)
    expect(equal).toHaveBeenCalledWith(undefined, false)
    expect(result.current).toBeUndefined()

    rerender({ selector: selectFalse, compare: strict })

    expect(strict).toHaveBeenCalledWith(undefined, false)
    expect(result.current).toBe(false)
  })

  it('does not re-run a stable selector when the component re-renders with an unchanged store value', () => {
    const store = createStore<State>({ a: 1, b: 2 })
    const selector = vi.fn((state: State) => state.a)

    function Comp({ label }: { label: string }) {
      const value = useSelector(store, selector)

      return (
        <p>
          {label}: {value}
        </p>
      )
    }

    const { getByText, rerender } = render(<Comp label="First" />)

    expect(getByText('First: 1')).toBeInTheDocument()
    expect(selector).toHaveBeenCalledTimes(1)

    rerender(<Comp label="Second" />)

    expect(getByText('Second: 1')).toBeInTheDocument()
    expect(selector).toHaveBeenCalledTimes(1)
  })

  it('keeps the previous selection identity when compare returns true', () => {
    const store = createStore({ items: [1, 2], other: 0 })
    const selections: Array<{ items: Array<number> }> = []

    function Comp() {
      const selected = useSelector(store, (state) => ({ items: state.items }), {
        compare: compareShallow,
      })
      selections.push(selected)

      return <p>Items: {selected.items.join(',')}</p>
    }

    const { getByText, rerender } = render(<Comp />)

    expect(getByText('Items: 1,2')).toBeInTheDocument()
    expect(selections).toHaveLength(1)

    // The selection is shallowly equal, so the component must not re-render.
    act(() => {
      store.setState((prev) => ({ ...prev, other: 1 }))
    })

    expect(selections).toHaveLength(1)

    // The inline selector has a new identity on every render; compare still
    // runs against the previous selection so the component receives the same
    // object.
    rerender(<Comp />)

    expect(selections).toHaveLength(2)
    expect(selections[1]).toBe(selections[0])

    act(() => {
      store.setState((prev) => ({ ...prev, items: [...prev.items, 3] }))
    })

    expect(getByText('Items: 1,2,3')).toBeInTheDocument()
    expect(selections).toHaveLength(3)
    expect(selections[2]).not.toBe(selections[0])
  })

  it('re-runs a new selector and returns its selection', () => {
    const store = createStore<State>({ a: 1, b: 2 })
    const selectA = vi.fn((state: State) => state.a)
    const selectB = vi.fn((state: State) => state.b)

    function Comp({ selector }: { selector: (state: State) => number }) {
      const value = useSelector(store, selector)

      return <p>Value: {value}</p>
    }

    const { getByText, rerender } = render(<Comp selector={selectA} />)

    expect(getByText('Value: 1')).toBeInTheDocument()
    expect(selectA).toHaveBeenCalledTimes(1)
    expect(selectB).not.toHaveBeenCalled()

    rerender(<Comp selector={selectB} />)

    expect(getByText('Value: 2')).toBeInTheDocument()
    expect(selectA).toHaveBeenCalledTimes(1)
    expect(selectB).toHaveBeenCalledTimes(1)

    rerender(<Comp selector={selectA} />)

    expect(getByText('Value: 1')).toBeInTheDocument()
    expect(selectA).toHaveBeenCalledTimes(2)
    expect(selectB).toHaveBeenCalledTimes(1)
  })

  it('re-runs the installed selector exactly once per store update', () => {
    const store = createStore<State>({ a: 1, b: 2 })
    const selector = vi.fn((state: State) => state.a)
    const renderSpy = vi.fn()

    function Comp() {
      const value = useSelector(store, selector)
      renderSpy()

      return <p>Value: {value}</p>
    }

    const { getByText } = render(<Comp />)

    expect(getByText('Value: 1')).toBeInTheDocument()
    expect(selector).toHaveBeenCalledTimes(1)
    expect(renderSpy).toHaveBeenCalledTimes(1)

    act(() => {
      store.setState((prev) => ({ ...prev, a: 10 }))
    })

    expect(getByText('Value: 10')).toBeInTheDocument()
    expect(selector).toHaveBeenCalledTimes(2)
    expect(renderSpy).toHaveBeenCalledTimes(2)

    // An update that leaves the selection unchanged still runs the selector once
    // to find that out, but does not re-render.
    act(() => {
      store.setState((prev) => ({ ...prev, b: 20 }))
    })

    expect(getByText('Value: 10')).toBeInTheDocument()
    expect(selector).toHaveBeenCalledTimes(3)
    expect(renderSpy).toHaveBeenCalledTimes(2)
  })
})

describe('useSelector subscription cleanup', () => {
  it('keeps the subscription through StrictMode replay and inline selector changes', () => {
    class Source {
      value = 1
      listeners = new Set<(value: number) => void>()
      subscriptions = 0
      cleanups = 0

      get() {
        return this.value
      }

      subscribe(listener: (value: number) => void) {
        this.subscriptions++
        this.listeners.add(listener)
        return {
          unsubscribe: () => {
            this.cleanups++
            this.listeners.delete(listener)
          },
        }
      }
    }

    const source = new Source()
    function Comp({ offset }: { offset: number }) {
      const value = useSelector(source, (state) => state + offset, {
        compare: (a, b) => a === b,
      })
      return <p>Value: {value}</p>
    }

    const { getByText, rerender, unmount } = render(
      <StrictMode>
        <Comp offset={0} />
      </StrictMode>,
    )
    expect(getByText('Value: 1')).toBeInTheDocument()
    expect(source.listeners.size).toBe(1)
    expect(source.subscriptions).toBe(source.cleanups + 1)
    const subscriptions = source.subscriptions
    const cleanups = source.cleanups

    rerender(
      <StrictMode>
        <Comp offset={10} />
      </StrictMode>,
    )
    expect(getByText('Value: 11')).toBeInTheDocument()
    expect(source.subscriptions).toBe(subscriptions)
    expect(source.cleanups).toBe(cleanups)

    unmount()
    expect(source.listeners.size).toBe(0)
    expect(source.cleanups).toBe(source.subscriptions)
  })

  it('keeps the committed source subscribed while a source change suspends', async () => {
    const first = createAtom(1)
    const second = createAtom(10)
    const subscribeFirst = vi.spyOn(first, 'subscribe')
    const subscribeSecond = vi.spyOn(second, 'subscribe')
    const pending = new Promise<never>(() => {})
    const readSecond = vi.fn((value: number) => value)

    function Value({ mode }: { mode: 'first' | 'second' }) {
      const value = useSelector(
        mode === 'first' ? first : second,
        mode === 'first' ? undefined : readSecond,
      )
      if (mode === 'second') {
        use(pending)
      }
      return <output data-testid="source-value">{value}</output>
    }

    function Comp() {
      const [mode, setMode] = useState<'first' | 'second'>('first')
      return (
        <>
          <button
            type="button"
            onClick={() => startTransition(() => setMode('second'))}
          >
            Switch source
          </button>
          <Suspense fallback={<p>Loading</p>}>
            <Value mode={mode} />
          </Suspense>
        </>
      )
    }

    const { getByRole, getByTestId } = render(<Comp />)
    expect(subscribeFirst).toHaveBeenCalledTimes(1)
    fireEvent.click(getByRole('button', { name: 'Switch source' }))
    await waitFor(() => expect(readSecond).toHaveBeenCalled())
    expect(subscribeSecond).not.toHaveBeenCalled()

    act(() => {
      first.set(2)
      second.set(20)
    })
    expect(getByTestId('source-value')).toHaveTextContent('2')

    expect(subscribeSecond).not.toHaveBeenCalled()
  })

  it('unsubscribes through the subscription object so `this`-based sources clean up', () => {
    const listeners = new Set<(value: number) => void>()

    class Subscription {
      closed = false

      constructor(private readonly listener: (value: number) => void) {}

      // Throws if React calls it detached from the subscription object.
      unsubscribe() {
        this.closed = true
        listeners.delete(this.listener)
      }
    }

    const source = {
      get: () => 1,
      subscribe: (listener: (value: number) => void) => {
        listeners.add(listener)
        return new Subscription(listener)
      },
    }

    function Comp() {
      const value = useSelector(source)

      return <p>Value: {value}</p>
    }

    const { getByText, unmount } = render(<Comp />)

    expect(getByText('Value: 1')).toBeInTheDocument()
    expect(listeners.size).toBe(1)

    unmount()

    expect(listeners.size).toBe(0)
  })

  it('moves the subscription when the source changes', () => {
    function createSource(initial: number) {
      const listeners = new Set<(value: number) => void>()
      let value = initial

      return {
        listeners,
        get: () => value,
        set: (next: number) => {
          value = next
          listeners.forEach((listener) => listener(next))
        },
        subscribe: (listener: (value: number) => void) => {
          listeners.add(listener)
          return {
            unsubscribe: () => {
              listeners.delete(listener)
            },
          }
        },
      }
    }

    const first = createSource(1)
    const second = createSource(10)

    function Comp({ source }: { source: typeof first }) {
      const value = useSelector(source)

      return <p>Value: {value}</p>
    }

    const { getByText, rerender } = render(<Comp source={first} />)

    expect(getByText('Value: 1')).toBeInTheDocument()
    expect(first.listeners.size).toBe(1)

    rerender(<Comp source={second} />)

    expect(getByText('Value: 10')).toBeInTheDocument()
    expect(first.listeners.size).toBe(0)
    expect(second.listeners.size).toBe(1)

    act(() => {
      second.set(20)
    })

    expect(getByText('Value: 20')).toBeInTheDocument()
  })
})

describe('useSelector compare changes', () => {
  it('uses the compare function from the latest render', () => {
    type State = { a: number; b: number }
    const store = createStore<State>({ a: 0, b: 0 })
    const compareA = (x: State, y: State) => x.a === y.a
    const compareB = (x: State, y: State) => x.b === y.b
    const renderSpy = vi.fn()

    function Comp({ compare }: { compare: typeof compareA }) {
      const value = useSelector(store, undefined, { compare })
      renderSpy()

      return (
        <p>
          a{value.a} b{value.b}
        </p>
      )
    }

    const { getByText, rerender } = render(<Comp compare={compareA} />)

    expect(getByText('a0 b0')).toBeInTheDocument()

    // compareA ignores `b`, so this update does not re-render.
    act(() => {
      store.setState((prev) => ({ ...prev, b: 1 }))
    })

    expect(getByText('a0 b0')).toBeInTheDocument()
    expect(renderSpy).toHaveBeenCalledTimes(1)

    rerender(<Comp compare={compareB} />)

    expect(getByText('a0 b1')).toBeInTheDocument()
    expect(renderSpy).toHaveBeenCalledTimes(2)

    // compareB ignores `a`, so this update does not re-render.
    act(() => {
      store.setState((prev) => ({ ...prev, a: 1 }))
    })

    expect(getByText('a0 b1')).toBeInTheDocument()
    expect(renderSpy).toHaveBeenCalledTimes(2)

    act(() => {
      store.setState((prev) => ({ ...prev, b: 2 }))
    })

    expect(getByText('a1 b2')).toBeInTheDocument()
    expect(renderSpy).toHaveBeenCalledTimes(3)
  })
})

describe('useStore', () => {
  it('is a compatibility alias for useSelector', async () => {
    const store = createStore(0)

    function Comp() {
      const value = useStore(store, (state) => state)

      return (
        <div>
          <p>Value: {value}</p>
          <button
            type="button"
            onClick={() => store.setState((prev) => prev + 1)}
          >
            Update
          </button>
        </div>
      )
    }

    const { getByText } = render(<Comp />)

    expect(getByText('Value: 0')).toBeInTheDocument()

    await user.click(getByText('Update'))

    await waitFor(() => expect(getByText('Value: 1')).toBeInTheDocument())
  })

  it('supports atom sources through the deprecated alias', async () => {
    const atom = createAtom(0)

    function Comp() {
      const value = useStore(atom, (state) => state)

      return (
        <div>
          <p>Value: {value}</p>
          <button type="button" onClick={() => atom.set((prev) => prev + 1)}>
            Update
          </button>
        </div>
      )
    }

    const { getByText } = render(<Comp />)

    expect(getByText('Value: 0')).toBeInTheDocument()

    await user.click(getByText('Update'))

    await waitFor(() => expect(getByText('Value: 1')).toBeInTheDocument())
  })
})

describe('_useStore', () => {
  it('returns selected state and actions for stores with actions', async () => {
    const store = createStore({ count: 0 }, ({ setState }) => ({
      inc: () => setState((prev) => ({ count: prev.count + 1 })),
    }))

    function Comp() {
      const [count, { inc }] = _useStore(store, (state) => state.count)

      return (
        <div>
          <p>Count: {count}</p>
          <button type="button" onClick={() => inc()}>
            Inc
          </button>
        </div>
      )
    }

    const { getByText } = render(<Comp />)
    expect(getByText('Count: 0')).toBeInTheDocument()

    await user.click(getByText('Inc'))

    await waitFor(() => expect(getByText('Count: 1')).toBeInTheDocument())
  })

  it('returns selected state and setState for plain stores', async () => {
    const store = createStore(0)

    function Comp() {
      const [value, setState] = _useStore(store, (state) => state)

      return (
        <div>
          <p>Value: {value}</p>
          <button type="button" onClick={() => setState((prev) => prev + 1)}>
            Inc
          </button>
        </div>
      )
    }

    const { getByText } = render(<Comp />)
    expect(getByText('Value: 0')).toBeInTheDocument()

    await user.click(getByText('Inc'))

    await waitFor(() => expect(getByText('Value: 1')).toBeInTheDocument())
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
    // @ts-expect-error
    expect(compareShallow(objA, objB)).toBe(false)
  })

  test('should return false for objects with different structures', () => {
    const objA = { a: 1, b: 'hello' }
    const objB = [1, 'hello']
    // @ts-expect-error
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
    // @ts-expect-error
    expect(compareShallow(objA, objB)).toBe(false)
  })

  test('should return true for shallow equal objects with symbol keys', () => {
    const sym = Symbol.for('key')
    const objA = { [sym]: 1 }
    const objB = { [sym]: 1 }
    expect(compareShallow(objA, objB)).toBe(true)
  })

  test('should return false for shallow different values for symbol keys', () => {
    const sym = Symbol.for('key')
    const objA = { [sym]: 1 }
    const objB = { [sym]: 2 }
    expect(compareShallow(objA, objB)).toBe(false)
  })

  test('should return true for non-enumerable keys', () => {
    const objA = {}
    const objB = {}

    Object.defineProperty(objA, 'a', {
      enumerable: false,
      value: 1,
    })

    Object.defineProperty(objB, 'a', {
      enumerable: false,
      value: 2,
    })

    expect(compareShallow(objA, objB)).toBe(true)
  })

  test('should handle arrays inside of a useSelector', async () => {
    const store = createStore({ one: 1, two: 2 })

    function Comp() {
      const values = useSelector(store, (state) => [state.one, state.two])

      return (
        <div>
          <p>Values: {values.join(',')}</p>
          <button
            type="button"
            onClick={() =>
              store.setState((prev) => ({ ...prev, one: prev.one + 1 }))
            }
          >
            Update one
          </button>
          <button
            type="button"
            onClick={() =>
              store.setState((prev) => ({ ...prev, two: prev.two + 1 }))
            }
          >
            Update two
          </button>
        </div>
      )
    }

    const { getByText } = render(<Comp />)
    expect(getByText('Values: 1,2')).toBeInTheDocument()

    await user.click(getByText('Update one'))

    await waitFor(() => expect(getByText('Values: 2,2')).toBeInTheDocument())

    await user.click(getByText('Update two'))

    await waitFor(() => expect(getByText('Values: 2,3')).toBeInTheDocument())
  })
})
