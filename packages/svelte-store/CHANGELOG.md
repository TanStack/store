# @tanstack/svelte-store

## 0.12.5

### Patch Changes

- [#425](https://github.com/TanStack/store/pull/425) [`154dd7d`](https://github.com/TanStack/store/commit/154dd7df4daa690649b0b0b1465c6b7087d1d23a) - Add `.js` extensions to the `useAtom`, `useStore`, and `_useStore` re-exports in `index.svelte.ts` so the published package loads under Node ESM and resolves under `node16`/`nodenext` TypeScript module resolution
- Updated dependencies [[`84fdd68`](https://github.com/TanStack/store/commit/84fdd68092e7452971e878ad67a5a2657d128caa), [`772f781`](https://github.com/TanStack/store/commit/772f7812c985996deb4e9a56ee0f5034855a43d1), [`a67af73`](https://github.com/TanStack/store/commit/a67af73703c412dfd1897b7e5228a55662dedbe2)]:
  - @tanstack/store@0.11.4

## 0.12.4

### Patch Changes

- [#415](https://github.com/TanStack/store/pull/415) [`75b976a`](https://github.com/TanStack/store/commit/75b976ae4d0773846cf0ba3501a876aecf9a131d) - Deprecate the experimental `_useStore` hook. Read state with `useSelector` and write through `store.actions` or `store.setState` instead. `_useStore` will be removed in the next major version.
- Updated dependencies [[`75b976a`](https://github.com/TanStack/store/commit/75b976ae4d0773846cf0ba3501a876aecf9a131d)]:
  - @tanstack/store@0.11.3

## 0.12.3

### Patch Changes

- [#364](https://github.com/TanStack/store/pull/364) [`b1107ef`](https://github.com/TanStack/store/commit/b1107eff535258a567fd98c933f402ade449aadc) - Fix `useSelector` object selection comparisons by preserving raw value identity.

## 0.12.2

### Patch Changes

- Updated dependencies [[`e06c28c`](https://github.com/TanStack/store/commit/e06c28cbdf3514c4edd5dfc29c4d05e396363605)]:
  - @tanstack/store@0.11.2

## 0.12.1

### Patch Changes

- Updated dependencies [[`1d7c87e`](https://github.com/TanStack/store/commit/1d7c87e9a3e465fbc88d1a57c46e7b454ee3eb65)]:
  - @tanstack/store@0.11.1

## 0.12.0

### Minor Changes

- Hooks included in this release: ([#306](https://github.com/TanStack/store/pull/306))
  - useAtom
  - useSelector
  - useStore (deprecated, replaced by useSelector)
  - createStoreContext (provides StoreProvider and useStoreContext for context-based consumption)

### Patch Changes

- Updated dependencies [[`4d87a83`](https://github.com/TanStack/store/commit/4d87a83158d0966cbbaf38cd51419693641f57fa)]:
  - @tanstack/store@0.11.0

## 0.11.0

### Minor Changes

- chore: update deps and change build process to tsdown ([#304](https://github.com/TanStack/store/pull/304))

### Patch Changes

- Updated dependencies [[`66e3010`](https://github.com/TanStack/store/commit/66e30108f49b5bf4c9796c9c98a009c08520c9a9)]:
  - @tanstack/store@0.10.0

## 0.10.3

### Patch Changes

- Updated dependencies [[`d8b51a7`](https://github.com/TanStack/store/commit/d8b51a7e2b8e42a38d6dab9e4aae139d6fb1c153)]:
  - @tanstack/store@0.9.3

## 0.10.2

### Patch Changes

- Updated dependencies [[`84dc3eb`](https://github.com/TanStack/store/commit/84dc3eb3fac116fdf5c2a527b017a44e848be6f3)]:
  - @tanstack/store@0.9.2

## 0.10.1

### Patch Changes

- Updated dependencies [[`77c872f`](https://github.com/TanStack/store/commit/77c872fcbbc399374a9a0bc1c31568097bd20cf6)]:
  - @tanstack/store@0.9.1

## 0.10.0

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

## 0.9.1

### Patch Changes

- Updated dependencies [[`3096bf2`](https://github.com/TanStack/store/commit/3096bf2132f33197c1b41ea00f875009705bc488)]:
  - @tanstack/store@0.8.1
