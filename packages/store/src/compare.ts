type Compare = (a: unknown, b: unknown) => boolean

export function compareShallow<T>(objA: T, objB: T): boolean {
  return (
    Object.is(objA, objB) ||
    (isObject(objA) && isObject(objB) && compareObjects(objA, objB, Object.is))
  )
}

export function compareDeep<T>(objA: T, objB: T): boolean {
  // created on first use, so primitive and identical inputs allocate nothing
  let seen: WeakMap<object, WeakSet<object>> | undefined

  const deepEvaluate: Compare = (a, b) => {
    if (Object.is(a, b)) {
      return true
    }

    if (!isObject(a) || !isObject(b)) {
      return false
    }

    // guards against circular references
    seen ??= new WeakMap()
    let seenB = seen.get(a)

    if (seenB?.has(b)) return true

    if (!seenB) {
      seenB = new WeakSet()
      seen.set(a, seenB)
    }

    seenB.add(b)

    return compareObjects(a, b, deepEvaluate)
  }

  return deepEvaluate(objA, objB)
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null
}

function compareObjects(objA: any, objB: any, compareValues: Compare): boolean {
  // guards against runtime cross type evaluation; past this point both
  // objects share a prototype, so `objA instanceof X` implies the same of objB
  if (Object.getPrototypeOf(objA) !== Object.getPrototypeOf(objB)) {
    return false
  }

  if (objA instanceof Date) {
    return objA.getTime() === objB.getTime()
  }

  if (typeof File !== 'undefined' && objA instanceof File) {
    return (
      objA.name === objB.name &&
      objA.size === objB.size &&
      objA.type === objB.type &&
      objA.lastModified === objB.lastModified
    )
  }

  // Map and Set are traversed before custom `equals` is consulted
  if (objA instanceof Map) {
    if (objA.size !== objB.size) return false

    for (const [k, v] of objA) {
      if (!objB.has(k) || !compareValues(v, objB.get(k))) return false
    }

    return true
  }

  if (objA instanceof Set) {
    if (objA.size !== objB.size) return false

    // Check for the same reference first, since unchanged elements usually
    // are, and build the fallback list once rather than once per element.
    // With `Object.is` the fallback never matches, because `has` already
    // uses the looser SameValueZero.
    let valuesB: Array<unknown> | undefined
    for (const v of objA) {
      if (objB.has(v)) continue
      valuesB ??= [...objB]
      if (!valuesB.some((bv) => compareValues(v, bv))) return false
    }

    return true
  }

  if (
    objA.constructor === objB.constructor &&
    typeof objA.equals === 'function' &&
    typeof objB.equals === 'function'
  ) {
    return objA.equals(objB)
  }

  // String keys then symbol keys, in the same order as before, without
  // allocating a combined key list for either object
  const keysA = Object.keys(objA)
  const symbolsA = Object.getOwnPropertySymbols(objA)

  return (
    keysA.length + symbolsA.length ===
      Object.keys(objB).length + Object.getOwnPropertySymbols(objB).length &&
    compareKeys(objA, objB, keysA, compareValues) &&
    compareKeys(objA, objB, symbolsA, compareValues)
  )
}

function compareKeys(
  objA: any,
  objB: any,
  keys: Array<string | symbol>,
  compareValues: Compare,
): boolean {
  for (const key of keys) {
    if (
      !{}.hasOwnProperty.call(objB, key) ||
      !(compareValues === Object.is
        ? Object.is(objA[key], objB[key])
        : compareValues(objA[key], objB[key]))
    ) {
      return false
    }
  }

  return true
}
