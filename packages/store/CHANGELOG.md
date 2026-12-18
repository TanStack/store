# @tanstack/store

## 0.11.4

### Patch Changes

- [#410](https://github.com/TanStack/store/pull/410) [`84fdd68`](https://github.com/TanStack/store/commit/84fdd68092e7452971e878ad67a5a2657d128caa) - Keep async atoms reactive after their promises resolve or reject, and ignore outdated results when a newer invocation has started.

- [#427](https://github.com/TanStack/store/pull/427) [`772f781`](https://github.com/TanStack/store/commit/772f7812c985996deb4e9a56ee0f5034855a43d1) - Compare regular expression patterns and flags in `compareDeep` and `compareShallow` so changes are not silently skipped.

- [#428](https://github.com/TanStack/store/pull/428) [`a67af73`](https://github.com/TanStack/store/commit/a67af73703c412dfd1897b7e5228a55662dedbe2) - Keep computed atom subscriptions active when a getter throws. Notify observers through their optional error handler, rethrow the cached error on reads, and resume value notifications when the getter recovers.

  Notify mounted React and Preact selectors when a computed getter throws so the nearest error boundary can render its fallback.

## 0.11.3

### Patch Changes

- [#415](https://github.com/TanStack/store/pull/415) [`75b976a`](https://github.com/TanStack/store/commit/75b976ae4d0773846cf0ba3501a876aecf9a131d) - Add `compareShallow` and `compareDeep` equality helpers. Pass either one as the `compare` option to `useSelector` (or `injectSelector`) to skip updates when a selector returns a new object or array with the same contents.

## 0.11.2

### Patch Changes

- [#369](https://github.com/TanStack/store/pull/369) [`e06c28c`](https://github.com/TanStack/store/commit/e06c28cbdf3514c4edd5dfc29c4d05e396363605) - Prevent atom reads inside subscription observers from becoming subscription dependencies and causing unrelated updates to notify the observer.

## 0.11.1

### Patch Changes

- Inline reactive flag constants in generated builds to improve tree-shaking. ([#350](https://github.com/TanStack/store/pull/350))

## 0.11.0

### Minor Changes

- Hooks included in this release: ([#306](https://github.com/TanStack/store/pull/306))
  - useAtom
  - useSelector
  - useStore (deprecated, replaced by useSelector)
  - createStoreContext (provides StoreProvider and useStoreContext for context-based consumption)

## 0.10.0

### Minor Changes

- chore: update deps and change build process to tsdown ([#304](https://github.com/TanStack/store/pull/304))

## 0.9.3

### Patch Changes

- Improve tree-shaking of alien-signals ([#297](https://github.com/TanStack/store/pull/297))

## 0.9.2

### Patch Changes

- Fix a regression where mutable atoms could be updated internally with no updater and have their snapshot replaced with `undefined`. ([#289](https://github.com/TanStack/store/pull/289))

  Mutable atoms now ignore internal no-argument `_update()` calls, while computed atoms keep existing recomputation behavior. This prevents external-store state from disappearing during reactive graph cleanup.

## 0.9.1

### Patch Changes

- derived createStore now returns readonly store ([#278](https://github.com/TanStack/store/pull/278))

## 0.9.0

### Minor Changes

- ## Breaking changes ([#265](https://github.com/TanStack/store/pull/265))
  - `new Store()` is now `createStore()`
  - `new Derived()` is now a derived `createStore()`:
    ```ts
    const derived = createStore(() => store.state * 2)
    ```
  - `new Effect()` removed in favor of `store.subscribe()`:
    ```ts
    const { unsubscribe } = store.subscribe(() => {
      console.log(store.state)
    })
    ```
  - Uses [alien-signals](https://github.com/nicepkg/alien-signals) under the hood for efficient reactivity

## 0.8.1

### Patch Changes

- Fix Issues with Derived Fields not Retriggering ([#274](https://github.com/TanStack/store/pull/274))
