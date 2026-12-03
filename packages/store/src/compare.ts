export function compareShallow<T>(objA: T, objB: T): boolean {
  if (Object.is(objA, objB)) {
    return true
  }

  if (!isObject(objA) || !isObject(objB)) {
    return false
  }

  const result = compareCommon(objA, objB)
  if (result !== undefined) {
    return result
  }

  if (objA instanceof Map && objB instanceof Map) {
    if (objA.size !== objB.size) return false

    for (const [k, v] of objA) {
      if (!objB.has(k) || !Object.is(v, objB.get(k))) return false
    }

    return true
  }

  if (objA instanceof Set && objB instanceof Set) {
    if (objA.size !== objB.size) return false

    for (const v of objA) {
      if (!objB.has(v)) return false
    }

    return true
  }

  const keysA = getOwnKeys(objA)

  if (keysA.length !== getOwnKeys(objB).length) {
    return false
  }

  for (const key of keysA) {
    if (
      !Object.prototype.hasOwnProperty.call(objB, key) ||
      !Object.is(objA[key as keyof T], objB[key as keyof T])
    ) {
      return false
    }
  }

  return true
}

export function compareDeep<T>(objA: T, objB: T): boolean {
  return deepEvaluate(objA, objB, new WeakMap())
}

function deepEvaluate<T>(
  objA: T,
  objB: T,
  seen: WeakMap<object, WeakSet<object>>,
): boolean {
  if (Object.is(objA, objB)) {
    return true
  }

  if (!isObject(objA) || !isObject(objB)) {
    return false
  }

  // guards against circular references
  let seenB = seen.get(objA)

  if (seenB?.has(objB)) return true

  if (!seenB) {
    seenB = new WeakSet()
    seen.set(objA, seenB)
  }

  seenB.add(objB)

  const result = compareCommon(objA, objB)
  if (result !== undefined) {
    return result
  }

  if (objA instanceof Map && objB instanceof Map) {
    if (objA.size !== objB.size) return false

    for (const [k, v] of objA) {
      if (!objB.has(k) || !deepEvaluate(v, objB.get(k), seen)) return false
    }

    return true
  }

  if (objA instanceof Set && objB instanceof Set) {
    if (objA.size !== objB.size) return false

    // Check for the same reference first, since unchanged elements usually
    // are, and build the fallback list once rather than once per element.
    let valuesB: Array<unknown> | undefined
    for (const v of objA) {
      if (objB.has(v)) continue
      valuesB ??= [...objB]
      if (!valuesB.some((bv) => deepEvaluate(v, bv, seen))) return false
    }

    return true
  }

  const keysA = getOwnKeys(objA)

  if (keysA.length !== getOwnKeys(objB).length) {
    return false
  }

  for (const key of keysA) {
    if (
      !Object.prototype.hasOwnProperty.call(objB, key) ||
      !deepEvaluate(objA[key as keyof T], objB[key as keyof T], seen)
    ) {
      return false
    }
  }

  return true
}

function isObject<T>(value: T): value is T & object {
  return typeof value === 'object' && value !== null
}

/**
 * Mode-agnostic checks shared by shallow and deep comparison.
 * Returns a boolean when the result is decided, or `undefined` when the
 * caller should continue with its own Map/Set/key traversal.
 */
function compareCommon(objA: object, objB: object): boolean | undefined {
  // guards against runtime cross type evaluation
  if (Object.getPrototypeOf(objA) !== Object.getPrototypeOf(objB)) {
    return false
  }

  if (objA instanceof Date && objB instanceof Date) {
    return objA.getTime() === objB.getTime()
  }

  if (
    typeof File !== 'undefined' &&
    objA instanceof File &&
    objB instanceof File
  ) {
    return (
      objA.name === objB.name &&
      objA.size === objB.size &&
      objA.type === objB.type &&
      objA.lastModified === objB.lastModified
    )
  }

  // Map and Set are traversed by the caller before custom `equals` is consulted
  if (objA instanceof Map || objA instanceof Set) {
    return undefined
  }

  if (
    objA.constructor === objB.constructor &&
    typeof (objA as { equals?: unknown }).equals === 'function' &&
    typeof (objB as { equals?: unknown }).equals === 'function'
  ) {
    return (objA as { equals: (other: unknown) => boolean }).equals(objB)
  }

  return undefined
}

function getOwnKeys(obj: object): Array<string | symbol> {
  return (Object.keys(obj) as Array<string | symbol>).concat(
    Object.getOwnPropertySymbols(obj),
  )
}
