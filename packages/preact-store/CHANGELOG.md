# @tanstack/preact-store

## 0.13.7

### Patch Changes

- [#428](https://github.com/TanStack/store/pull/428) [`a67af73`](https://github.com/TanStack/store/commit/a67af73703c412dfd1897b7e5228a55662dedbe2) - Keep computed atom subscriptions active when a getter throws. Notify observers through their optional error handler, rethrow the cached error on reads, and resume value notifications when the getter recovers.

  Notify mounted React and Preact selectors when a computed getter throws so the nearest error boundary can render its fallback.

- Updated dependencies [[`84fdd68`](https://github.com/TanStack/store/commit/84fdd68092e7452971e878ad67a5a2657d128caa), [`772f781`](https://github.com/TanStack/store/commit/772f7812c985996deb4e9a56ee0f5034855a43d1), [`a67af73`](https://github.com/TanStack/store/commit/a67af73703c412dfd1897b7e5228a55662dedbe2)]:
  - @tanstack/store@0.11.4

## 0.13.6

### Patch Changes

- [#415](https://github.com/TanStack/store/pull/415) [`75b976a`](https://github.com/TanStack/store/commit/75b976ae4d0773846cf0ba3501a876aecf9a131d) - Deprecate the experimental `_useStore` hook. Read state with `useSelector` and write through `store.actions` or `store.setState` instead. `_useStore` will be removed in the next major version.
- Updated dependencies [[`75b976a`](https://github.com/TanStack/store/commit/75b976ae4d0773846cf0ba3501a876aecf9a131d)]:
  - @tanstack/store@0.11.3

## 0.13.5

### Patch Changes

- [#370](https://github.com/TanStack/store/pull/370) [`ad9a372`](https://github.com/TanStack/store/commit/ad9a3724643881dfe1fb75ed9c7e77a0b27e53cc) - Add Preact v11 to peerDependencies

## 0.13.4

### Patch Changes

- Updated dependencies [[`e06c28c`](https://github.com/TanStack/store/commit/e06c28cbdf3514c4edd5dfc29c4d05e396363605)]:
  - @tanstack/store@0.11.2

## 0.13.3

### Patch Changes

- [#367](https://github.com/TanStack/store/pull/367) [`43bb6ee`](https://github.com/TanStack/store/commit/43bb6ee86f217bf86667cb4c04258b7df1d32245) - Fix stale `useSelector` results when a selector changes while the store snapshot stays unchanged, including selectors that capture component props. Preserve snapshot caching for selectors that return fresh arrays or objects.

## 0.13.2

### Patch Changes

- Updated dependencies [[`1d7c87e`](https://github.com/TanStack/store/commit/1d7c87e9a3e465fbc88d1a57c46e7b454ee3eb65)]:
  - @tanstack/store@0.11.1

## 0.13.1

### Patch Changes

- useSelector handles unstable selector functions now ([#318](https://github.com/TanStack/store/pull/318))

## 0.13.0

### Minor Changes

- Hooks included in this release: ([#306](https://github.com/TanStack/store/pull/306))
  - useAtom
  - useSelector
  - useStore (deprecated, replaced by useSelector)
  - createStoreContext (provides StoreProvider and useStoreContext for context-based consumption)

### Patch Changes

- Updated dependencies [[`4d87a83`](https://github.com/TanStack/store/commit/4d87a83158d0966cbbaf38cd51419693641f57fa)]:
  - @tanstack/store@0.11.0

## 0.12.0

### Minor Changes

- chore: update deps and change build process to tsdown ([#304](https://github.com/TanStack/store/pull/304))

### Patch Changes

- Updated dependencies [[`66e3010`](https://github.com/TanStack/store/commit/66e30108f49b5bf4c9796c9c98a009c08520c9a9)]:
  - @tanstack/store@0.10.0

## 0.11.3

### Patch Changes

- Updated dependencies [[`d8b51a7`](https://github.com/TanStack/store/commit/d8b51a7e2b8e42a38d6dab9e4aae139d6fb1c153)]:
  - @tanstack/store@0.9.3

## 0.11.2

### Patch Changes

- Updated dependencies [[`84dc3eb`](https://github.com/TanStack/store/commit/84dc3eb3fac116fdf5c2a527b017a44e848be6f3)]:
  - @tanstack/store@0.9.2

## 0.11.1

### Patch Changes

- Updated dependencies [[`77c872f`](https://github.com/TanStack/store/commit/77c872fcbbc399374a9a0bc1c31568097bd20cf6)]:
  - @tanstack/store@0.9.1

## 0.11.0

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

### Patch Changes

- Updated dependencies [[`dace25f`](https://github.com/TanStack/store/commit/dace25f65c082b12b8b0fbcc5a5b6aa0b83bc8eb)]:
  - @tanstack/store@0.9.0

## 0.10.2

### Patch Changes

- Updated dependencies [[`3096bf2`](https://github.com/TanStack/store/commit/3096bf2132f33197c1b41ea00f875009705bc488)]:
  - @tanstack/store@0.8.1
