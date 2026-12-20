import {
  DIRTY,
  MUTABLE,
  NONE,
  PENDING,
  RECURSED_CHECK,
  UNPROPAGATED,
  WATCHING,
  createReactiveSystem,
  isOnPath,
} from './alien'

import type { CheckStack, Link, ReactiveNode } from './alien'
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
  _update: (
    getValue?: T | ((snapshot: T) => T),
    edge?: Link,
    stack?: CheckStack,
  ) => boolean
  get: () => T
  subscribe: (observerOrFn: Observer<T> | ((value: T) => void)) => Subscription
}

const queuedEffects: Array<Effect | undefined> = []
let cycle = 0
const { link, unlink, propagate, checkDirty, shallowPropagate } =
  createReactiveSystem({
    update(atom: InternalAtom<any>, edge, stack): boolean {
      return atom._update(undefined, edge, stack)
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

// Keep the presence of a failure distinct from its thrown value, even undefined.
interface Failure {
  error: unknown
}

let notifyIndex = 0
let queuedEffectsLength = 0
let flushing = false
let flushFailure: Failure | undefined
let checkingEffect: Effect | undefined
let activeSub: ReactiveNode | undefined
let failedReads: FailedReads | undefined
let batchDepth = 0

export function batch(fn: () => void) {
  let failure: Failure | undefined
  ++batchDepth
  try {
    fn()
  } catch (error) {
    failure = { error }
  }
  if (!--batchDepth) return flushQueue(failure)
  if (failure) throw failure.error
}

function purgeDeps(sub: ReactiveNode) {
  const depsTail = sub.depsTail
  let dep = depsTail !== undefined ? depsTail.nextDep : sub.deps
  while (dep !== undefined) {
    dep = unlink(dep, sub)
  }
}

export function flush(): void {
  if (!batchDepth) flushQueue()
}

function flushQueue(failure?: Failure): void {
  const nested = flushing
  const previousFailure = flushFailure
  flushing = true
  flushFailure = failure
  try {
    while (notifyIndex < queuedEffectsLength) {
      const current = queuedEffects[notifyIndex]!
      queuedEffects[notifyIndex++] = undefined
      try {
        current.notify()
      } catch (error) {
        flushFailure ??= { error }
        // A nested write can be caught and retried by the current subscriber.
        // The outer flush resumes once that subscriber has unwound.
        if (nested) break
      }
    }
    if (!nested) {
      notifyIndex = 0
      queuedEffectsLength = 0
    }
    if (flushFailure) throw flushFailure.error
  } finally {
    flushing = nested
    flushFailure = previousFailure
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
  let computedError: ComputedError | undefined
  let version = 0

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
      // A comparison can fail and recover to the same value within a batch.
      // Only a subscriber that saw the error needs that recovery notification.
      let observedVersion: number | undefined
      const e = effect(() => {
        const previousError = computedError
        let value: T
        try {
          value = atom.get()
        } catch (error) {
          // A read earlier in the batch can already have marked this effect
          // dirty. Only a cached failure has been reported to its caller.
          if (computedError?.reportToWriter && observedVersion !== undefined) {
            if (computedError !== previousError) throw error
            return
          }
          observedVersion = -1
          const reportError = obs.error
          return reportError && (() => reportError(error))
        }
        if (observedVersion === undefined) {
          observedVersion = version
        } else if (observedVersion !== version) {
          observedVersion = version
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
    _update(getValue, edge, stack): boolean {
      const prevSub = activeSub
      const prevFailedReads = failedReads
      const previousError = computedError
      // Concrete async results keep the dependencies collected by the getter.
      const shouldTrackDeps =
        isComputed && (getValue === undefined || typeof getValue === 'function')
      if (shouldTrackDeps) {
        activeSub = atom
        failedReads = undefined
        ++cycle
        atom.depsTail = undefined
        atom.flags = MUTABLE | RECURSED_CHECK
      } else if (getValue === undefined) {
        // Mutable atoms can be marked dirty by the reactive graph, but they should
        // never be recomputed without an explicit value/updater.
        return false
      }
      let compare: AtomOptions<T>['compare']
      try {
        const oldValue = atom._snapshot
        let newValue: T
        if (getValue === undefined) {
          try {
            newValue = getter(oldValue)
          } catch (error) {
            computedError = { error }
            return true
          }
          // Track the inputs even if looking up the comparator throws.
          compare = options?.compare ?? Object.is
        } else {
          // Resolve the option before invoking a mutable updater, as usual.
          compare = options?.compare ?? Object.is
          newValue =
            typeof getValue === 'function'
              ? (getValue as (snapshot: T) => T)(oldValue)
              : getValue
        }
        const changed = oldValue === undefined || !compare(oldValue, newValue)
        if (changed) {
          atom._snapshot = newValue
          ++version
        }
        computedError = undefined
        return changed || previousError !== undefined
      } catch (error) {
        if (!shouldTrackDeps) throw error
        if (prevSub === undefined && atom.subs === undefined) {
          // A standalone read can retry immediately.
          atom.flags |= DIRTY
          throw error
        }
        // Finish updating the graph before get() throws, just as for a
        // getter error. A reader can catch it and still track the next input.
        const check = checkingEffect
        const reader = check?.deps?.dep
        const handledBy = previousError?.comparison
        const comparison: ComparisonHandler = {}
        computedError = {
          error,
          comparison,
          retryOnRead: compare === undefined,
        }
        if (prevSub && prevSub.flags & MUTABLE) {
          if (reader) comparison.reader = new WeakSet([reader])
        } else if (
          reader &&
          prevSub === check &&
          handledBy?.reader?.has(reader) &&
          !handledBy.escaped?.has(reader) &&
          isOnPath(
            edge,
            stack,
            ({ sub, dep }) =>
              !!handledBy.read?.get(sub)?.has(dep) &&
              !handledBy.escaped?.has(sub),
          )
        ) {
          computedError.comparison = handledBy
        } else {
          // A direct read throws to its caller. During notification an earlier
          // failure can take precedence, so let observers handle this one.
          computedError.reportToWriter = !prevSub || !flushFailure
          if (check && prevSub === check) {
            // Keep the reader pending. A retry must check the latest input
            // before deciding whether to consume the cached failure.
            atom.flags |= UNPROPAGATED
            if (check.flags !== NONE) queuedEffects[--notifyIndex] = check
            throw error
          }
        }
        return true
      } finally {
        activeSub = prevSub
        if (shouldTrackDeps) {
          // Dependency tracking includes reads made by the comparator.
          if (failedReads || previousError?.causes) {
            finishReads(atom, previousError, computedError)
          }
          // A getter error is itself observable through get(), even if the
          // value recovers before the subscription runs at the end of a batch.
          if (
            computedError &&
            !computedError.comparison &&
            !computedError.causes
          ) {
            ++version
          }
          failedReads = prevFailedReads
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
      if (
        flags & DIRTY ||
        (computedError?.retryOnRead && !activeSub) ||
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
      if (activeSub !== undefined) {
        link(atom, activeSub, cycle)
      }
      if (computedError !== undefined) {
        const { error, comparison, causes } = computedError
        if (activeSub && activeSub.flags & MUTABLE) {
          if (comparison) trackComparison(comparison, activeSub, atom, error)
          if (causes) {
            for (const cause of causes) {
              trackComparison(cause, activeSub, atom, error)
            }
          }
        }
        throw error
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

interface ComputedError extends Failure {
  reportToWriter?: boolean
  comparison?: ComparisonHandler
  causes?: Set<ComparisonHandler>
  retryOnRead?: boolean
}

// A retry belongs to the subscribed reader and the getter that handled
// the comparison. Track the getter/dependency pair because links can be
// rebuilt. A cached failure must not keep any of these nodes alive.
interface ComparisonHandler {
  reader?: WeakSet<ReactiveNode>
  read?: WeakMap<ReactiveNode, WeakSet<ReactiveNode>>
  escaped?: WeakSet<ReactiveNode>
}

type FailedReads = Map<ComparisonHandler, { first: boolean; error: unknown }>

function trackComparison(
  handler: ComparisonHandler,
  getter: ReactiveNode,
  dep: ReactiveNode,
  error: unknown,
) {
  failedReads ??= new Map()
  if (failedReads.has(handler)) return
  // Claim the first read before a nested getter (e.g. in finally) can
  // finish a cached read of the same failure.
  const first = !handler.read
  if (first && handler.reader) {
    handler.read = new WeakMap([[getter, new WeakSet([dep])]])
  }
  failedReads.set(handler, { first, error })
}

function finishReads(
  getter: ReactiveNode,
  previous?: ComputedError,
  failure?: ComputedError,
) {
  for (const [handler, { first, error }] of failedReads ?? []) {
    if (failure && Object.is(failure.error, error)) {
      // Follow the comparison through getters, including cached reads. If
      // several reads threw the same value, any of them could have escaped.
      failure.causes ??= new Set()
      failure.causes.add(handler)
      if (first) {
        // A forwarding getter leaves the claim to the enclosing getter.
        if (!handler.reader?.has(getter)) handler.read = undefined
      } else if (!previous?.causes?.has(handler)) {
        // A sibling can expose the failure even with the fallback on the path.
        handler.escaped ??= new WeakSet()
        handler.escaped.add(getter)
      }
    }
  }
  // The reader can switch back to its fallback before the next write.
  if (previous?.causes) {
    for (const handler of previous.causes) {
      if (!failure?.causes?.has(handler)) handler.escaped?.delete(getter)
    }
  }
}

interface Effect extends ReactiveNode {
  notify: () => void
  stop: () => void
}

function checkPendingEffect(sub: Effect): boolean {
  const prevSub = activeSub
  const prevCheck = checkingEffect
  activeSub = sub
  checkingEffect = sub
  try {
    return checkDirty(sub.deps!, sub)
  } finally {
    activeSub = prevSub
    checkingEffect = prevCheck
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
