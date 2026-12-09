import { useEffect, useRef, useSyncExternalStore } from 'react'

export interface UseSelectorOptions<TSelected> {
  compare?: (a: TSelected, b: TSelected) => boolean
}

type SelectionSource<T> = {
  get: () => T
  subscribe: (
    listener: (value: T) => void,
    onError?: (error: unknown) => void,
  ) => {
    unsubscribe: () => void
  }
}

/**
 * Per-component callbacks and the committed selection used to seed new callbacks.
 * Each snapshot callback keeps its own cache across interrupted renders.
 */
type Instance<TSource, TSelected> = {
  source?: SelectionSource<TSource>
  selector?: (snapshot: TSource) => TSelected
  compare?: (a: TSelected, b: TSelected) => boolean
  subscribe?: (onStoreChange: () => void) => () => void
  getSnapshot?: () => TSelected
  committedSelection?: { value: TSelected }
}

function identity<TSource, TSelected>(snapshot: TSource): TSelected {
  return snapshot as unknown as TSelected
}

function defaultCompare<T>(a: T, b: T) {
  return a === b
}

function createSubscribe<T>(source: SelectionSource<T>) {
  return (onStoreChange: () => void) => {
    const subscription = source.subscribe(onStoreChange, onStoreChange)
    return () => subscription.unsubscribe()
  }
}

// Keep snapshot inputs out of the subscription's closure scope. This also
// avoids nesting the snapshot callback inside a render's conditional scope.
function createGetSnapshot<TSource, TSelected>(
  source: SelectionSource<TSource>,
  selector: (snapshot: TSource) => TSelected,
  compare: (a: TSelected, b: TSelected) => boolean,
  instance: Instance<TSource, TSelected>,
): () => TSelected {
  let cache: { snapshot: TSource; selection: { value: TSelected } } | undefined

  return () => {
    const snapshot = source.get()
    if (cache && Object.is(cache.snapshot, snapshot)) {
      return cache.selection.value
    }

    const selected = selector(snapshot)
    const previous = cache?.selection ?? instance.committedSelection
    const selection =
      previous && compare(previous.value, selected)
        ? previous
        : { value: selected }

    cache ??= { snapshot, selection }
    cache.snapshot = snapshot
    cache.selection = selection
    return selection.value
  }
}

/**
 * Selects a slice of state from an atom or store and subscribes the component
 * to that selection.
 *
 * This is the primary React read hook for TanStack Store. It works with any
 * source that exposes `get()` and `subscribe()`, including atoms, readonly
 * atoms, stores, and readonly stores.
 *
 * Omit the selector to subscribe to the whole value.
 *
 * @example
 * ```tsx
 * const count = useSelector(counterStore, (state) => state.count)
 * ```
 *
 * @example
 * ```tsx
 * const value = useSelector(countAtom)
 * ```
 */
export function useSelector<TSource, TSelected = NoInfer<TSource>>(
  source: SelectionSource<TSource>,
  selector: (snapshot: TSource) => TSelected = identity,
  options?: UseSelectorOptions<TSelected>,
): TSelected {
  const compare = options?.compare ?? defaultCompare

  // One ref instead of `useCallback`s. `useSyncExternalStore` re-subscribes
  // whenever `subscribe` changes identity and schedules a passive effect plus
  // a consistency check whenever `getSnapshot` does, so both are only rebuilt
  // when their inputs change.
  const instanceRef = useRef<Instance<TSource, TSelected> | null>(null)
  const instance = instanceRef.current ?? (instanceRef.current = {})
  const sourceChanged = instance.source !== source

  if (sourceChanged) {
    instance.subscribe = createSubscribe(source)
  }

  if (
    sourceChanged ||
    instance.selector !== selector ||
    instance.compare !== compare
  ) {
    instance.source = source
    instance.selector = selector
    instance.compare = compare

    // The closure captures its inputs instead of reading them from the
    // instance so that a render which suspends with a different selector
    // cannot change what the committed subscription selects. Each closure owns its cached selection.
    instance.getSnapshot = createGetSnapshot(
      source,
      selector,
      compare,
      instance,
    )
  }

  const selected = useSyncExternalStore(
    instance.subscribe!,
    instance.getSnapshot!,
    instance.getSnapshot,
  )

  useEffect(() => {
    if (instanceRef.current) {
      instanceRef.current.committedSelection = { value: selected }
    }
  }, [selected])

  return selected
}
