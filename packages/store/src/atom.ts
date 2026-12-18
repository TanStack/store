import {
  DIRTY,
  MUTABLE,
  NONE,
  PENDING,
  RECURSED_CHECK,
  WATCHING,
  createReactiveSystem,
} from './alien'

import type { ReactiveNode } from './alien'
import type {
  Atom,
  AtomOptions,
  Observer,
  ReadonlyAtom,
  Subscription,
} from './types'

export function toObserver<T>(
  nextHandler?: Observer<T> | ((value: T) => void),
  errorHandler?: (error: any) => void,
  completionHandler?: () => void,
): Observer<T> {
  const isObserver = typeof nextHandler === 'object'
  const self = isObserver ? nextHandler : undefined

  return {
    next: (isObserver ? nextHandler.next : nextHandler)?.bind(self),
    error: (isObserver ? nextHandler.error : errorHandler)?.bind(self),
    complete: (isObserver ? nextHandler.complete : completionHandler)?.bind(
      self,
    ),
  }
}

interface InternalAtom<T> extends ReactiveNode {
  _snapshot: T
  _update: (getValue?: T | ((snapshot: T) => T)) => boolean
  get: () => T
  subscribe: (observerOrFn: Observer<T> | ((value: T) => void)) => Subscription
}

const queuedEffects: Array<Effect | undefined> = []
let cycle = 0
const { link, unlink, propagate, checkDirty, shallowPropagate } =
  createReactiveSystem({
    update(atom: InternalAtom<any>): boolean {
      return atom._update()
    },
    // eslint-disable-next-line no-shadow
    notify(effect: Effect): void {
      queuedEffects[queuedEffectsLength++] = effect
      effect.flags &= ~WATCHING
    },
    unwatched(atom: InternalAtom<any>): void {
      if (atom.depsTail !== undefined) {
        atom.depsTail = undefined
        atom.flags = MUTABLE | DIRTY
        purgeDeps(atom)
      }
    },
  })

let notifyIndex = 0
let queuedEffectsLength = 0
let flushDepth = 0
let firstFailure: { error: unknown } | undefined
let failedComparisons: Set<ReactiveNode> | undefined
let interruptedGetter: { sub: ReactiveNode; error: unknown } | undefined
let activeSub: ReactiveNode | undefined
let batchDepth = 0

export function batch(fn: () => void) {
  try {
    ++batchDepth
    fn()
  } finally {
    if (!--batchDepth) {
      flush()
    }
  }
}

function purgeDeps(sub: ReactiveNode) {
  const depsTail = sub.depsTail
  let dep = depsTail !== undefined ? depsTail.nextDep : sub.deps
  while (dep !== undefined) {
    dep = unlink(dep, sub)
  }
}

// Computed atoms can depend on each other without any queued subscribers.
// Only inspect the downstream graph when a comparison fails.
function hasPendingEffect(atom: ReactiveNode, reader?: ReactiveNode): boolean {
  if (!atom.subs && !reader?.subs) return false
  const nodes = new Set([atom])
  // A getter can start reading this dependency before get() has linked it.
  if (reader) nodes.add(reader)
  for (const node of nodes) {
    for (let edge = node.subs; edge; edge = edge.nextSub) {
      const sub = edge.sub
      if (sub.flags & MUTABLE) nodes.add(sub)
      else if (sub.flags & (DIRTY | PENDING)) return true
    }
  }
  return false
}

export function flush(): void {
  if (batchDepth > 0) {
    return
  }
  try {
    ++flushDepth
    while (notifyIndex < queuedEffectsLength) {
      const current = queuedEffects[notifyIndex]!
      queuedEffects[notifyIndex++] = undefined
      try {
        current.notify()
      } catch (error) {
        // Let nested writes throw to their caller. The outer flush resumes
        // once the active subscriber has unwound.
        if (flushDepth > 1) throw error
        firstFailure ??= { error }
        if (failedComparisons?.size) throw firstFailure.error
      }
    }
    // Keep consumed slots available to interrupted dependency checks.
    if (!firstFailure || flushDepth === 1) {
      notifyIndex = 0
      queuedEffectsLength = 0
      if (firstFailure) throw firstFailure.error
    }
  } finally {
    if (!--flushDepth) {
      firstFailure = undefined
      failedComparisons = undefined
      interruptedGetter = undefined
    }
  }
}

type AsyncAtomState<TData, TError = unknown> =
  | { status: 'pending' }
  | { status: 'done'; data: TData }
  | { status: 'error'; error: TError }

export function createAsyncAtom<T>(
  getValue: () => Promise<T>,
  options?: AtomOptions<AsyncAtomState<T>>,
): ReadonlyAtom<AsyncAtomState<T>> {
  const ref: { current?: InternalAtom<AsyncAtomState<T>> } = {}
  let currentInvocation: symbol
  const atom = createAtom<AsyncAtomState<T>>(() => {
    const invocation = Symbol()
    currentInvocation = invocation
    getValue().then(
      (data) => {
        if (invocation !== currentInvocation) return
        const internalAtom = ref.current!
        if (internalAtom._update({ status: 'done', data })) {
          const subs = internalAtom.subs
          if (subs !== undefined) {
            propagate(subs)
            shallowPropagate(subs)
            flush()
          }
        }
      },
      (error) => {
        if (invocation !== currentInvocation) return
        const internalAtom = ref.current!
        if (internalAtom._update({ status: 'error', error })) {
          const subs = internalAtom.subs
          if (subs !== undefined) {
            propagate(subs)
            shallowPropagate(subs)
            flush()
          }
        }
      },
    )

    return { status: 'pending' }
  }, options)
  ref.current = atom as unknown as InternalAtom<AsyncAtomState<T>>

  return atom
}

export function createAtom<T>(
  getValue: (prev?: NoInfer<T>) => T,
  options?: AtomOptions<T>,
): ReadonlyAtom<T>
export function createAtom<T>(
  initialValue: T,
  options?: AtomOptions<T>,
): Atom<T>
export function createAtom<T>(
  valueOrFn: T | ((prev?: T) => T),
  options?: AtomOptions<T>,
): Atom<T> | ReadonlyAtom<T> {
  const isComputed = typeof valueOrFn === 'function'
  const getter = valueOrFn as (prev?: T) => T
  let computedError: { error: unknown } | undefined

  // Create plain object atom
  const atom: InternalAtom<T> = {
    _snapshot: isComputed ? undefined! : valueOrFn,

    subs: undefined,
    subsTail: undefined,
    deps: undefined,
    depsTail: undefined,
    flags: isComputed ? NONE : MUTABLE,

    get(): T {
      if (activeSub !== undefined) {
        link(atom, activeSub, cycle)
      }
      return atom._snapshot
    },

    subscribe(
      observerOrFn: Observer<T> | ((value: T) => void),
      onError?: Observer<T>['error'],
    ) {
      const obs = toObserver(observerOrFn, onError)
      let observed = false
      const e = effect(() => {
        let value: T
        try {
          value = atom.get()
        } catch (error) {
          observed = true
          const reportError = obs.error
          return reportError && (() => reportError(error))
        }
        if (!observed) {
          observed = true
        } else {
          // Observer reads must not become dependencies of the subscription.
          // The enclosing effect restores activeSub in its finally block.
          activeSub = undefined
          obs.next?.(value)
        }
        return undefined
      })

      return {
        unsubscribe: () => {
          e.stop()
        },
      }
    },
    _update(getValue?: T | ((snapshot: T) => T)): boolean {
      const prevSub = activeSub
      const compare = options?.compare ?? Object.is
      // Concrete async results keep the dependencies collected by the getter.
      const shouldTrackDeps =
        isComputed && (getValue === undefined || typeof getValue === 'function')
      if (shouldTrackDeps) {
        activeSub = atom
        ++cycle
        atom.depsTail = undefined
        atom.flags = MUTABLE | RECURSED_CHECK
      } else if (getValue === undefined) {
        // Mutable atoms can be marked dirty by the reactive graph, but they should
        // never be recomputed without an explicit value/updater.
        return false
      }
      try {
        const oldValue = atom._snapshot
        let newValue: T
        if (getValue === undefined) {
          try {
            newValue = getter(oldValue)
          } catch (error) {
            // Only a failed dependency read can interrupt this getter. Its
            // own errors still go to the observer, even during recovery.
            if (
              interruptedGetter?.sub === atom &&
              Object.is(interruptedGetter.error, error)
            ) {
              throw error
            }
            computedError = { error }
            return true
          }
        } else {
          newValue =
            typeof getValue === 'function'
              ? (getValue as (snapshot: T) => T)(oldValue)
              : getValue
        }
        const changed = oldValue === undefined || !compare(oldValue, newValue)
        // A caught comparison can recover before the batch delivers its
        // notifications. Only that atom's success clears its failure.
        failedComparisons?.delete(atom)
        if (changed) {
          atom._snapshot = newValue
        }
        const recovered = computedError !== undefined
        computedError = undefined
        return changed || recovered
      } catch (error) {
        if (shouldTrackDeps && (flushDepth > 0 || batchDepth > 0)) {
          if (hasPendingEffect(atom, prevSub)) {
            failedComparisons ??= new Set()
            failedComparisons.add(atom)
            if (firstFailure) {
              atom.flags |= DIRTY
              if (prevSub) interruptedGetter = { sub: prevSub, error }
            }
          } else if (prevSub === undefined && atom.subs === undefined) {
            // A standalone read can retry immediately.
            atom.flags |= DIRTY
          } else {
            // Keep the failed read visible without leaving the atom dirty:
            // a new subscription needs the next input change to propagate.
            computedError = { error }
            if (atom.subs) shallowPropagate(atom.subs)
          }
        }
        throw error
      } finally {
        activeSub = prevSub
        if (shouldTrackDeps) {
          if (interruptedGetter?.sub === atom) interruptedGetter = undefined
          atom.flags &= ~RECURSED_CHECK
          purgeDeps(atom)
        }
      }
    },
  }

  if (isComputed) {
    atom.flags = MUTABLE | DIRTY
    atom.get = function (): T {
      const flags = atom.flags
      try {
        if (
          flags & DIRTY ||
          (flags & PENDING && checkDirty(atom.deps!, atom))
        ) {
          if (atom._update()) {
            const subs = atom.subs
            if (subs !== undefined) {
              shallowPropagate(subs)
            }
          }
        } else if (flags & PENDING) {
          atom.flags = flags & ~PENDING
        }
      } finally {
        // Even a failed initial read must subscribe to the atom it requested.
        if (activeSub !== undefined) {
          link(atom, activeSub, cycle)
        }
      }
      if (computedError !== undefined) {
        throw computedError.error
      }
      return atom._snapshot
    }
  } else {
    ;(atom as unknown as Atom<T>).set = function (
      // eslint-disable-next-line no-shadow
      valueOrFn: T | ((prev: T) => T),
    ): void {
      if (atom._update(valueOrFn)) {
        const subs = atom.subs
        if (subs !== undefined) {
          propagate(subs)
          shallowPropagate(subs)
          flush()
        }
      }
    }
  }

  return atom as unknown as Atom<T> | ReadonlyAtom<T>
}

interface Effect extends ReactiveNode {
  notify: () => void
  stop: () => void
}

function checkPendingEffect(sub: Effect): boolean {
  try {
    return checkDirty(sub.deps!, sub)
  } catch (error) {
    // If draining after a subscriber error interrupted a dependency check,
    // put the effect back in order. Its subscriber hasn't run yet.
    if (firstFailure && failedComparisons?.size) {
      queuedEffects[--notifyIndex] = sub
    }
    throw error
  }
}

function effect(fn: () => (() => void) | undefined): Effect {
  const run = () => {
    const prevSub = activeSub
    activeSub = effectObj
    ++cycle
    effectObj.depsTail = undefined
    effectObj.flags = WATCHING | RECURSED_CHECK
    let afterTracking: ReturnType<typeof fn>
    try {
      afterTracking = fn()
    } finally {
      activeSub = prevSub
      effectObj.flags &= ~RECURSED_CHECK
      purgeDeps(effectObj)
    }
    if (afterTracking) {
      // An error handler may update a dependency and schedule this effect again.
      activeSub = undefined
      try {
        afterTracking()
      } finally {
        activeSub = prevSub
      }
    }
  }
  const effectObj: Effect = {
    deps: undefined,
    depsTail: undefined,
    subs: undefined,
    subsTail: undefined,
    flags: WATCHING | RECURSED_CHECK,

    notify(): void {
      const flags = this.flags
      if (flags & DIRTY || (flags & PENDING && checkPendingEffect(this))) {
        run()
      } else {
        this.flags = WATCHING
      }
    },

    stop(): void {
      this.flags = NONE
      this.depsTail = undefined
      purgeDeps(this)
    },
  }

  try {
    run()
  } catch (error) {
    effectObj.stop()
    throw error
  }

  return effectObj
}
