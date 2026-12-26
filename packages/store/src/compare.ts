export function compareShallow<T>(objA: T, objB: T): boolean {
  return _evaluate(objA, objB, { mode: 'shallow' }, new WeakMap())
}

export function compareDeep<T>(objA: T, objB: T): boolean {
  return _evaluate(objA, objB, { mode: 'deep' }, new WeakMap())
}

function _evaluate<T>(
  objA: T,
  objB: T,
  config: { mode: 'shallow' | 'deep' },
  seen: WeakMap<object, WeakSet<object>>,
): boolean {
  if (Object.is(objA, objB)) {
    return true
  }

  if (
    typeof objA !== 'object' ||
    objA === null ||
    typeof objB !== 'object' ||
    objB === null
  ) {
    return false
  }

  // guards against circular references
  if (config.mode === 'deep') {
    let seenB = seen.get(objA as object)

    if (seenB?.has(objB as object)) return true

    if (!seenB) {
      seenB = new WeakSet()
      seen.set(objA as object, seenB)
    }

    seenB.add(objB as object)
  }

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

  if (objA instanceof Map && objB instanceof Map) {
    if (objA.size !== objB.size) return false

    if (config.mode === 'deep') {
      for (const [k, v] of objA) {
        if (!objB.has(k) || !_evaluate(v, objB.get(k), config, seen))
          return false
      }
    }

    if (config.mode === 'shallow') {
      for (const [k, v] of objA) {
        if (!objB.has(k) || !Object.is(v, objB.get(k))) return false
      }
    }

    return true
  }

  if (objA instanceof Set && objB instanceof Set) {
    if (objA.size !== objB.size) return false

    if (config.mode === 'deep') {
      for (const v of objA) {
        if (![...objB].some((bv) => _evaluate(v, bv, config, seen)))
          return false
      }
    }

    if (config.mode === 'shallow') {
      for (const v of objA) {
        if (!objB.has(v)) return false
      }
    }

    return true
  }

  if (
    objA.constructor === objB.constructor &&
    typeof (objA as { equals?: unknown }).equals === 'function' &&
    typeof (objB as { equals?: unknown }).equals === 'function'
  ) {
    return (objA as unknown as { equals: (other: unknown) => boolean }).equals(
      objB,
    )
  }

  // A RegExp stores its pattern and flags outside its enumerable properties.
  // Leave the mutable matching cursor (lastIndex) out of the comparison.
  if (
    objA instanceof RegExp &&
    objB instanceof RegExp &&
    (objA.source !== objB.source || objA.flags !== objB.flags)
  ) {
    return false
  }

  // An ArrayBuffer or DataView stores its bytes outside its enumerable
  // properties, so compare the bytes themselves. A detached buffer has no
  // readable bytes and only matches another detached buffer.
  const bytesA = getBufferBytes(objA)
  const bytesB = getBufferBytes(objB)

  if (bytesA !== undefined && bytesB !== undefined) {
    if (bytesA === null || bytesB === null) {
      if (bytesA !== bytesB) return false
    } else if (
      bytesA.byteLength !== bytesB.byteLength ||
      bytesA.some((byte, index) => byte !== bytesB[index])
    ) {
      return false
    }
  }

  const keysA = getOwnKeys(objA as object)
  const keysB = getOwnKeys(objB as object)

  if (keysA.length !== keysB.length) {
    return false
  }

  if (config.mode === 'deep') {
    for (const key of keysA) {
      if (
        !Object.prototype.hasOwnProperty.call(objB, key) ||
        !_evaluate(objA[key as keyof T], objB[key as keyof T], config, seen)
      ) {
        return false
      }
    }
  }

  if (config.mode === 'shallow') {
    for (const key of keysA) {
      if (
        !Object.prototype.hasOwnProperty.call(objB, key) ||
        !Object.is(objA[key as keyof T], objB[key as keyof T])
      ) {
        return false
      }
    }
  }

  return true
}

function getBufferBytes(obj: unknown): Uint8Array | null | undefined {
  // Cheap filter first: ordinary objects take this path on every
  // comparison, and brand-checking them would throw (and catch) several
  // TypeErrors each time. Reading Symbol.toStringTag is not an option
  // here: a custom tag would hide a real buffer, and a throwing tag
  // getter would break comparisons of ordinary objects. The filter only
  // decides whether to brand-check below.
  //
  // Brand-check through the prototype accessors instead of instanceof so
  // buffers and views from another realm (iframe, vm context) are still
  // recognized; instanceof only matches this realm's constructors.
  if (ArrayBuffer.isView(obj)) {
    // Typed arrays already compare by their indexed properties; only a
    // DataView needs its bytes read here. Checking the prototype tag
    // keeps typed arrays out of the brand-check fallback entirely.
    if (!(obj instanceof DataView)) {
      const tag = prototypeTag(obj)
      if (tag !== 'DataView' && tag !== null) return undefined
    }
    if (!hasBrand(DataView.prototype, 'buffer', obj)) {
      return undefined
    }
    return readableBytes(() => {
      // Read the window through the native getters: own properties named
      // buffer/byteOffset/byteLength would shadow the real window.
      const buffer = nativeGet<ArrayBufferLike>(
        DataView.prototype,
        'buffer',
        obj,
      )
      return isDetached(buffer)
        ? null
        : new Uint8Array(
            buffer,
            nativeGet<number>(DataView.prototype, 'byteOffset', obj),
            nativeGet<number>(DataView.prototype, 'byteLength', obj),
          )
    })
  }

  if (
    !(obj instanceof ArrayBuffer) &&
    !(
      typeof SharedArrayBuffer !== 'undefined' &&
      obj instanceof SharedArrayBuffer
    )
  ) {
    const tag = prototypeTag(obj)
    if (tag !== 'ArrayBuffer' && tag !== 'SharedArrayBuffer' && tag !== null) {
      return undefined
    }
  }

  if (hasBrand(ArrayBuffer.prototype, 'byteLength', obj)) {
    return readableBytes(() =>
      isDetached(obj as ArrayBuffer)
        ? null
        : new Uint8Array(obj as ArrayBuffer),
    )
  }

  if (
    typeof SharedArrayBuffer !== 'undefined' &&
    hasBrand(SharedArrayBuffer.prototype, 'byteLength', obj)
  ) {
    return readableBytes(() => new Uint8Array(obj as SharedArrayBuffer))
  }

  return undefined
}

// The native Symbol.toStringTag data property on the prototype chain, if
// any. Buffers and views from another realm fail instanceof, but their
// prototype chain still carries it. Reading the descriptor never invokes
// user code, unlike reading the tag itself. Returns null when the chain
// cannot be inspected (null prototype, or a Proxy prototype whose traps
// throw) so the caller falls back to the brand checks instead of
// classifying the value as non-binary.
function prototypeTag(obj: unknown): string | null | undefined {
  try {
    let prototype = Object.getPrototypeOf(obj)
    if (prototype === null) return null
    while (prototype !== null && prototype !== Object.prototype) {
      const tag = Object.getOwnPropertyDescriptor(
        prototype,
        Symbol.toStringTag,
      )?.value
      if (typeof tag === 'string') return tag
      prototype = Object.getPrototypeOf(prototype)
    }
    return undefined
  } catch {
    return null
  }
}

function hasBrand(prototype: object, accessor: string, obj: unknown): boolean {
  try {
    nativeGet(prototype, accessor, obj)
    return true
  } catch {
    return false
  }
}

function nativeGet<T>(prototype: object, accessor: string, obj: unknown): T {
  const get = Object.getOwnPropertyDescriptor(prototype, accessor)?.get
  if (!get) throw new TypeError(`Missing ${accessor} getter`)
  return get.call(obj) as T
}

function readableBytes(read: () => Uint8Array | null): Uint8Array | null {
  try {
    return read()
  } catch {
    // The bytes are unreadable: a detached buffer on a runtime without
    // ArrayBuffer.prototype.detached, or a DataView whose window fell out
    // of bounds after its resizable buffer shrank. Treat it like a
    // detached buffer instead of throwing out of the comparison.
    return null
  }
}

function isDetached(buffer: ArrayBufferLike): boolean {
  try {
    return nativeGet<boolean>(ArrayBuffer.prototype, 'detached', buffer)
  } catch {
    // No detached getter (older runtime, or a SharedArrayBuffer, which
    // cannot be detached). Do not read the shadowable `detached`
    // property: a truly detached buffer still throws when its bytes are
    // read, and readableBytes converts that throw to null.
    return false
  }
}

function getOwnKeys(obj: object): Array<string | symbol> {
  return (Object.keys(obj) as Array<string | symbol>).concat(
    Object.getOwnPropertySymbols(obj),
  )
}
