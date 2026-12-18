import { untrack } from 'svelte'
import type { Atom, ReadonlyAtom, ReadonlyStore, Store } from '@tanstack/store'

export interface UseSelectorOptions<TSelected> {
  compare?: (a: TSelected, b: TSelected) => boolean
}

function defaultCompare<T>(a: T, b: T) {
  return a === b
}

/**
 * Selects a slice of state from an atom or store and exposes it through a
 * rune-friendly holder object.
 *
 * Read the selected value from `.current`.
 *
 * @example
 * ```ts
 * const count = useSelector(counterStore, (state) => state.count)
 * console.log(count.current)
 * ```
 *
 * @example
 * ```ts
 * const doubled = useSelector(countAtom, (value) => value * 2)
 * ```
 */
export function useSelector<TState, TSelected = NoInfer<TState>>(
  source:
    | Atom<TState>
    | ReadonlyAtom<TState>
    | Store<TState, any>
    | ReadonlyStore<TState>,
  selector: (state: NoInfer<TState>) => TSelected = (d) => d as any,
  options: UseSelectorOptions<TSelected> = {},
): { readonly current: TSelected } {
  const compare = options.compare ?? defaultCompare
  let slice = $state.raw(selector(source.get()))

  $effect(() => {
    const handleStoreChange = () => {
      const data = selector(source.get())
      if (compare(slice, data)) {
        return
      }
      slice = data
    }

    const subscription = source.subscribe(handleStoreChange)
    try {
      // Catch changes made before subscribing, without tracking `slice`.
      untrack(handleStoreChange)
    } catch (error) {
      subscription.unsubscribe()
      throw error
    }

    return () => subscription.unsubscribe()
  })

  return {
    get current() {
      return slice
    },
  }
}
