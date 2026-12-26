import { describe, expect, it, vi } from 'vitest'
import { compareDeep, compareShallow, createAtom } from '../src'

const comparators = [
  { name: 'compareShallow', compare: compareShallow },
  { name: 'compareDeep', compare: compareDeep },
]

describe('evaluate', () => {
  it('should test equality between primitives', () => {
    const numbersTrue = compareShallow(1, 1)
    expect(numbersTrue).toEqual(true)

    const stringFalse = compareShallow('uh oh', '')
    expect(stringFalse).toEqual(false)

    const boolTrue = compareShallow(true, true)
    expect(boolTrue).toEqual(true)

    const nullFalse = compareShallow(null, {})
    expect(nullFalse).toEqual(false)

    const undefinedFalse = compareShallow(undefined, null)
    expect(undefinedFalse).toEqual(false)
  })

  it.each(comparators)(
    '$name compares regular expression patterns and flags',
    ({ compare }) => {
      expect(compare(/search/i, /search/i)).toBe(true)
      expect(compare(/search/i, /replace/i)).toBe(false)
      expect(compare(/search/i, /search/)).toBe(false)

      // Matching advances lastIndex without changing the pattern or flags.
      const used = /search/g
      used.test('search')
      expect(compare(used, /search/g)).toBe(true)

      const taggedA = Object.assign(/search/, { tag: 'a' })
      const taggedB = Object.assign(/search/, { tag: 'b' })
      expect(compare(taggedA, taggedB)).toBe(false)
    },
  )

  it.each(comparators)(
    '$name updates an atom when its regular expression changes',
    ({ compare }) => {
      const atom = createAtom(/^before/, { compare })
      const onChange = vi.fn()
      const subscription = atom.subscribe(onChange)

      try {
        atom.set(/^before/)
        expect(onChange).not.toHaveBeenCalled()

        const next = /^after/
        atom.set(next)
        expect(atom.get()).toBe(next)
        expect(onChange).toHaveBeenCalledExactlyOnceWith(next)
      } finally {
        subscription.unsubscribe()
      }
    },
  )

  it.each(comparators)(
    '$name compares ArrayBuffer and DataView bytes',
    ({ compare }) => {
      const buffer = (...bytes: Array<number>) => new Uint8Array(bytes).buffer

      expect(compare(buffer(1, 2, 3), buffer(1, 2, 3))).toBe(true)
      expect(compare(buffer(1, 2, 3), buffer(1, 2, 4))).toBe(false)
      expect(compare(buffer(1, 2, 3), buffer(1, 2))).toBe(false)
      expect(compare(buffer(), buffer())).toBe(true)

      expect(
        compare(new DataView(buffer(1, 2, 3)), new DataView(buffer(1, 2, 3))),
      ).toBe(true)
      expect(
        compare(new DataView(buffer(1, 2, 3)), new DataView(buffer(1, 9, 3))),
      ).toBe(false)
      // A view only compares the bytes inside its window.
      expect(
        compare(
          new DataView(buffer(9, 1, 2, 9), 1, 2),
          new DataView(buffer(1, 2)),
        ),
      ).toBe(true)

      // Own properties shadowing the DataView window accessors must not
      // hide the real window bytes.
      const shadowedA = Object.defineProperty(
        new DataView(buffer(1, 2, 3, 4)),
        'byteLength',
        { value: 2 },
      )
      const shadowedB = Object.defineProperty(
        new DataView(buffer(1, 2, 9, 9)),
        'byteLength',
        { value: 2 },
      )
      expect(compare(shadowedA, shadowedB)).toBe(false)

      const taggedA = Object.assign(buffer(1), { tag: 'a' })
      const taggedB = Object.assign(buffer(1), { tag: 'b' })
      expect(compare(taggedA, taggedB)).toBe(false)

      // A custom Symbol.toStringTag must not hide the bytes.
      const customTag = (bytes: Array<number>) =>
        Object.defineProperty(buffer(...bytes), Symbol.toStringTag, {
          value: 'CustomBinary',
        })
      expect(compare(customTag([1]), customTag([2]))).toBe(false)
      expect(compare(customTag([1]), customTag([1]))).toBe(true)

      // An inherited throwing Symbol.toStringTag getter must not break
      // comparisons of ordinary objects.
      const throwingTag = {}
      Object.defineProperty(throwingTag, Symbol.toStringTag, {
        get() {
          throw new Error('tag')
        },
      })
      const withThrowingTag = (value: number) =>
        Object.assign(Object.create(throwingTag), { value })
      expect(compare(withThrowingTag(1), withThrowingTag(2))).toBe(false)
      expect(compare(withThrowingTag(1), withThrowingTag(1))).toBe(true)

      if (typeof SharedArrayBuffer !== 'undefined') {
        // A spoofed own `detached` property on a SharedArrayBuffer must
        // not make different bytes compare equal.
        const shared = (byte: number) => {
          const sharedBuffer = new SharedArrayBuffer(1)
          new Uint8Array(sharedBuffer)[0] = byte
          return Object.assign(sharedBuffer, { detached: true })
        }
        expect(compare(new DataView(shared(1)), new DataView(shared(2)))).toBe(
          false,
        )
        expect(compare(new DataView(shared(1)), new DataView(shared(1)))).toBe(
          true,
        )
      }
    },
  )

  it.each(comparators)(
    '$name compares ArrayBuffer and DataView bytes from another realm',
    ({ compare }) => {
      const iframe = document.createElement('iframe')
      document.body.appendChild(iframe)
      try {
        const foreign = iframe.contentWindow! as Window & typeof globalThis
        const buffer = (...bytes: Array<number>) =>
          new foreign.Uint8Array(bytes).buffer

        // Sanity: these really are foreign-realm values.
        expect(buffer(1) instanceof ArrayBuffer).toBe(false)

        expect(compare(buffer(1, 2, 3), buffer(1, 2, 3))).toBe(true)
        expect(compare(buffer(1, 2, 3), buffer(1, 2, 4))).toBe(false)
        expect(
          compare(
            new foreign.DataView(buffer(1, 2, 3)),
            new foreign.DataView(buffer(1, 2, 3)),
          ),
        ).toBe(true)
        expect(
          compare(
            new foreign.DataView(buffer(1, 2, 3)),
            new foreign.DataView(buffer(1, 9, 3)),
          ),
        ).toBe(false)
      } finally {
        iframe.remove()
      }
    },
  )

  it.each(comparators)(
    '$name does not throw when a Proxy prototype traps descriptor reads',
    ({ compare }) => {
      const prototype = new Proxy(
        {},
        {
          getOwnPropertyDescriptor() {
            throw new Error('descriptor trap')
          },
        },
      )
      const withProxyPrototype = (value: number) =>
        Object.assign(Object.create(prototype), { value })

      expect(compare(withProxyPrototype(1), withProxyPrototype(2))).toBe(
        false,
      )
      expect(compare(withProxyPrototype(1), withProxyPrototype(1))).toBe(true)

      // Typed arrays still compare by their indexed properties.
      expect(compare(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(
        true,
      )
      expect(compare(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(
        false,
      )
    },
  )

  it('compareDeep compares nested ArrayBuffer bytes', () => {
    const buffer = (...bytes: Array<number>) => new Uint8Array(bytes).buffer

    expect(compareDeep({ data: buffer(1, 2) }, { data: buffer(1, 2) })).toBe(
      true,
    )
    expect(compareDeep({ data: buffer(1, 2) }, { data: buffer(1, 3) })).toBe(
      false,
    )
  })

  it.each(comparators)(
    '$name does not throw on detached buffers',
    ({ compare }) => {
      const detach = (buffer: ArrayBuffer) => {
        structuredClone(buffer, { transfer: [buffer] })
        return buffer
      }

      const detached = detach(new ArrayBuffer(2))
      expect(compare(detached, new ArrayBuffer(0))).toBe(false)
      expect(compare(detached, detach(new ArrayBuffer(2)))).toBe(true)

      const viewBuffer = new ArrayBuffer(2)
      const detachedView = new DataView(viewBuffer)
      detach(viewBuffer)
      expect(compare(detachedView, new DataView(new ArrayBuffer(0)))).toBe(
        false,
      )
    },
  )

  it.each(comparators)(
    '$name does not throw on out-of-bounds DataViews',
    ({ compare }) => {
      const buffer = new ArrayBuffer(4, { maxByteLength: 8 })
      new Uint8Array(buffer).set([1, 2, 3, 4])
      const view = new DataView(buffer, 2, 2)
      const expected = new DataView(new Uint8Array([3, 4]).buffer)
      expect(compare(view, expected)).toBe(true)

      // Shrinking the resizable buffer leaves the view out of bounds;
      // reading its metadata throws, so it must not match a readable view.
      buffer.resize(1)
      expect(compare(view, expected)).toBe(false)
      expect(compare(view, new DataView(new ArrayBuffer(0)))).toBe(false)

      // Regrowing zero-fills the restored range, so the view is readable
      // again but no longer holds the original bytes.
      buffer.resize(4)
      expect(compare(view, new DataView(new Uint8Array([0, 0]).buffer))).toBe(
        true,
      )
      expect(compare(view, expected)).toBe(false)
    },
  )

  it.each(comparators)(
    '$name does not throw on detached buffers without the detached accessor',
    ({ compare }) => {
      const descriptor = Object.getOwnPropertyDescriptor(
        ArrayBuffer.prototype,
        'detached',
      )
      if (!descriptor?.configurable) return

      const detached = new ArrayBuffer(2)
      structuredClone(detached, { transfer: [detached] })

      // Simulate a runtime without ArrayBuffer.prototype.detached.
      Reflect.deleteProperty(ArrayBuffer.prototype, 'detached')
      try {
        expect(compare(detached, new ArrayBuffer(0))).toBe(false)
        expect(compare(new ArrayBuffer(0), new ArrayBuffer(0))).toBe(true)
      } finally {
        Object.defineProperty(ArrayBuffer.prototype, 'detached', descriptor)
      }
    },
  )

  it('should return false for runtime cross-type comparisons', () => {
    expect(compareShallow<any>(new Date(), new Map())).toEqual(false)
    expect(compareShallow<any>(new Date(), new Set())).toEqual(false)
    expect(compareShallow<any>(new Map(), new Set())).toEqual(false)
    expect(compareShallow<any>(new Date(), {})).toEqual(false)
    expect(compareShallow<any>(new Map(), {})).toEqual(false)
    expect(compareShallow<any>(new Set(), {})).toEqual(false)
  })

  it('should return false when comparing a subclass instance to a base class instance', () => {
    class ExtendedMap extends Map {}
    class ExtendedSet extends Set {}
    class ExtendedDate extends Date {}

    // subclass vs base class, different prototypes, never equal
    expect(compareShallow<any>(new ExtendedMap(), new Map())).toEqual(false)
    expect(compareShallow<any>(new Map(), new ExtendedMap())).toEqual(false)
    expect(compareShallow<any>(new ExtendedSet(), new Set())).toEqual(false)
    expect(compareShallow<any>(new Set(), new ExtendedSet())).toEqual(false)
    expect(compareShallow<any>(new ExtendedDate(), new Date())).toEqual(false)
    expect(compareShallow<any>(new Date(), new ExtendedDate())).toEqual(false)

    // two instances of the same subclass with equal contents are equal
    expect(compareShallow<any>(new ExtendedMap(), new ExtendedMap())).toEqual(
      true,
    )
    expect(compareShallow<any>(new ExtendedSet(), new ExtendedSet())).toEqual(
      true,
    )

    // same checks hold in deep mode
    expect(compareDeep<any>(new ExtendedMap(), new Map())).toEqual(false)
    expect(compareDeep<any>(new ExtendedSet(), new Set())).toEqual(false)
    expect(compareDeep<any>(new ExtendedDate(), new Date())).toEqual(false)
    expect(compareDeep<any>(new ExtendedMap(), new ExtendedMap())).toEqual(true)
    expect(compareDeep<any>(new ExtendedSet(), new ExtendedSet())).toEqual(true)
  })

  it('should not throw a runtime error when File is undefined in the environment', () => {
    vi.stubGlobal('File', undefined)

    const file1 = {
      name: 'hello.txt',
      size: 5,
      type: 'text/plain',
      lastModified: 0,
    }
    const file2 = {
      name: 'hello.txt',
      size: 5,
      type: 'text/plain',
      lastModified: 0,
    }

    try {
      expect(() => compareShallow(file1, file2)).not.toThrow()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  describe('shallow', () => {
    it('should test equality between arrays', () => {
      expect(compareShallow([], [])).toEqual(true)

      const arrayFalse = compareShallow([], [''])
      expect(arrayFalse).toEqual(false)

      const arrayDeepFalse = compareShallow([[1]], [])
      expect(arrayDeepFalse).toEqual(false)

      const arrayNestedFalse = compareShallow([[1]], [[1]])
      expect(arrayNestedFalse).toEqual(false)

      const arrayComplexFalse = compareShallow(
        [[{ test: 'true' }], null],
        [[1], {}],
      )
      expect(arrayComplexFalse).toEqual(false)

      const arrayComplexFalse2 = compareShallow(
        [[{ test: 'true' }], null],
        [[{ test: 'true' }], null],
      )
      expect(arrayComplexFalse2).toEqual(false)
    })

    it('should test equality between objects', () => {
      const objTrue = compareShallow({ test: 'same' }, { test: 'same' })
      expect(objTrue).toEqual(true)

      const objFalse = compareShallow({ test: 'not' }, { test: 'same' })
      expect(objFalse).toEqual(false)

      const objDeepFalse = compareShallow(
        { test: 'not' },
        { test: { test: 'same' } },
      )
      expect(objDeepFalse).toEqual(false)

      const objDeepArrFalse = compareShallow({ test: [] }, { test: [[]] })
      expect(objDeepArrFalse).toEqual(false)

      const objNullFalse = compareShallow({ test: '' }, null)
      expect(objNullFalse).toEqual(false)

      const objComplexFalse = compareShallow(
        { test: { testTwo: '' }, arr: [[1]] },
        { test: { testTwo: false }, arr: [[1], [0]] },
      )
      expect(objComplexFalse).toEqual(false)

      const objComplexShallowFalse = compareShallow(
        { test: { testTwo: '' }, arr: [[1]] },
        { test: { testTwo: '' }, arr: [[1]] },
      )
      expect(objComplexShallowFalse).toEqual(false)
    })

    it('should test equality between Date objects', () => {
      const date1 = new Date('2025-01-01T00:00:00.000Z')
      const date2 = new Date('2025-01-01T00:00:00.000Z')
      const date3 = new Date('2025-01-02T00:00:00.000Z')

      expect(compareShallow(date1, date2)).toEqual(true)
      expect(compareShallow(date1, date3)).toEqual(false)

      const dateObjectShallowFalse = compareShallow(
        { date: date1 },
        { date: date2 },
      )
      expect(dateObjectShallowFalse).toEqual(false)

      const dateObjectFalse = compareShallow({ date: date1 }, { date: date3 })
      expect(dateObjectFalse).toEqual(false)
    })

    it('should test equality between Map objects', () => {
      expect(
        compareShallow(
          new Map([
            ['a', 1],
            ['b', 2],
          ]),
          new Map([
            ['a', 1],
            ['b', 2],
          ]),
        ),
      ).toEqual(true)
      expect(compareShallow(new Map(), new Map())).toEqual(true)
      expect(
        compareShallow(
          new Map([['a', 1]]),
          new Map([
            ['a', 1],
            ['b', 2],
          ]),
        ),
      ).toEqual(false)
      expect(
        compareShallow(
          new Map([
            ['a', 1],
            ['b', 2],
          ]),
          new Map([
            ['a', 1],
            ['c', 2],
          ]),
        ),
      ).toEqual(false)
      expect(
        compareShallow(
          new Map([
            ['a', 1],
            ['b', 2],
          ]),
          new Map([
            ['a', 1],
            ['b', 3],
          ]),
        ),
      ).toEqual(false)

      const obj = { x: 1 }
      expect(
        compareShallow(new Map([['a', obj]]), new Map([['a', obj]])),
      ).toEqual(true)
      expect(
        compareShallow(new Map([['a', { x: 1 }]]), new Map([['a', { x: 1 }]])),
      ).toEqual(false)
    })

    it('should test equality between Set objects', () => {
      expect(compareShallow(new Set([1, 2, 3]), new Set([1, 2, 3]))).toEqual(
        true,
      )
      expect(compareShallow(new Set(), new Set())).toEqual(true)
      expect(compareShallow(new Set([1, 2]), new Set([1, 2, 3]))).toEqual(false)
      expect(compareShallow(new Set([1, 2, 3]), new Set([1, 2, 4]))).toEqual(
        false,
      )

      const obj = { x: 1 }
      expect(compareShallow(new Set([obj]), new Set([obj]))).toEqual(true)
      expect(compareShallow(new Set([{ x: 1 }]), new Set([{ x: 1 }]))).toEqual(
        false,
      )
    })

    it('should test equality between File objects', () => {
      const file1 = new File(['hello'], 'hello.txt', {
        type: 'text/plain',
        lastModified: 0,
      })
      const file2 = new File(['hello'], 'hello.txt', {
        type: 'text/plain',
        lastModified: 0,
      })
      const fileDiffName = new File(['hello'], 'world.txt', {
        type: 'text/plain',
        lastModified: 0,
      })
      const fileDiffType = new File(['hello'], 'hello.txt', {
        type: 'text/html',
        lastModified: 0,
      })
      const fileDiffSize = new File(['hello world'], 'hello.txt', {
        type: 'text/plain',
        lastModified: 0,
      })

      expect(compareShallow(file1, file2)).toEqual(true)
      expect(compareShallow(file1, fileDiffName)).toEqual(false)
      expect(compareShallow(file1, fileDiffType)).toEqual(false)
      expect(compareShallow(file1, fileDiffSize)).toEqual(false)

      expect(compareShallow({ file: file1 }, { file: file2 })).toEqual(false)
      expect(compareShallow({ file: file1 }, { file: fileDiffName })).toEqual(
        false,
      )
    })

    it('should test equality between objects with Symbol keys', () => {
      const sym = Symbol('id')

      expect(
        compareShallow({ [sym]: 1, name: 'foo' }, { [sym]: 1, name: 'foo' }),
      ).toEqual(true)
      expect(
        compareShallow({ [sym]: 1, name: 'foo' }, { [sym]: 2, name: 'foo' }),
      ).toEqual(false)
      expect(compareShallow({ [sym]: 1 } as any, {} as any)).toEqual(false)
      expect(compareShallow({} as any, { [sym]: 1 } as any)).toEqual(false)
    })
  })

  describe('deep', () => {
    it('should test equality between arrays', () => {
      expect(compareDeep([], [])).toEqual(true)

      const arrayFalse = compareDeep([], [''])
      expect(arrayFalse).toEqual(false)

      const arrayDeepFalse = compareDeep([[1]], [])
      expect(arrayDeepFalse).toEqual(false)

      const arrayDeepSearchTrue = compareDeep([[1]], [[1]])
      expect(arrayDeepSearchTrue).toEqual(true)

      const arrayComplexFalse = compareDeep(
        [[{ test: 'true' }], null],
        [[1], {}],
      )
      expect(arrayComplexFalse).toEqual(false)

      const arrayComplexTrue = compareDeep(
        [[{ test: 'true' }], null],
        [[{ test: 'true' }], null],
      )
      expect(arrayComplexTrue).toEqual(true)
    })

    it('should test equality between objects', () => {
      const objTrue = compareDeep({ test: 'same' }, { test: 'same' })
      expect(objTrue).toEqual(true)

      const objFalse = compareDeep({ test: 'not' }, { test: 'same' })
      expect(objFalse).toEqual(false)

      const objDeepFalse = compareDeep(
        { test: 'not' },
        { test: { test: 'same' } },
      )
      expect(objDeepFalse).toEqual(false)

      const objDeepArrFalse = compareDeep({ test: [] }, { test: [[]] })
      expect(objDeepArrFalse).toEqual(false)

      const objNullFalse = compareDeep({ test: '' }, null)
      expect(objNullFalse).toEqual(false)

      const objComplexFalse = compareDeep(
        { test: { testTwo: '' }, arr: [[1]] },
        { test: { testTwo: false }, arr: [[1], [0]] },
      )
      expect(objComplexFalse).toEqual(false)

      const objComplexTrue = compareDeep(
        { test: { testTwo: '' }, arr: [[1]] },
        { test: { testTwo: '' }, arr: [[1]] },
      )
      expect(objComplexTrue).toEqual(true)
    })

    it('should test equality between Date objects', () => {
      const date1 = new Date('2025-01-01T00:00:00.000Z')
      const date2 = new Date('2025-01-01T00:00:00.000Z')
      const date3 = new Date('2025-01-02T00:00:00.000Z')

      expect(compareDeep(date1, date2)).toEqual(true)
      expect(compareDeep(date1, date3)).toEqual(false)

      const dateObjectTrue = compareDeep({ date: date1 }, { date: date2 })
      expect(dateObjectTrue).toEqual(true)

      const dateObjectFalse = compareDeep({ date: date1 }, { date: date3 })
      expect(dateObjectFalse).toEqual(false)
    })

    it('should test equality between Map objects', () => {
      expect(
        compareDeep(
          new Map([
            ['a', 1],
            ['b', 2],
          ]),
          new Map([
            ['a', 1],
            ['b', 2],
          ]),
        ),
      ).toEqual(true)
      expect(compareDeep(new Map(), new Map())).toEqual(true)
      expect(
        compareDeep(
          new Map([['a', 1]]),
          new Map([
            ['a', 1],
            ['b', 2],
          ]),
        ),
      ).toEqual(false)
      expect(
        compareDeep(
          new Map([
            ['a', 1],
            ['b', 2],
          ]),
          new Map([
            ['a', 1],
            ['b', 3],
          ]),
        ),
      ).toEqual(false)

      expect(
        compareDeep(new Map([['a', { x: 1 }]]), new Map([['a', { x: 1 }]])),
      ).toEqual(true)
      expect(
        compareDeep(new Map([['a', { x: 1 }]]), new Map([['a', { x: 2 }]])),
      ).toEqual(false)
      expect(
        compareDeep(
          new Map([['a', { nested: { x: 1 } }]]),
          new Map([['a', { nested: { x: 1 } }]]),
        ),
      ).toEqual(true)
    })

    it('should test equality between Set objects', () => {
      expect(compareDeep(new Set([1, 2, 3]), new Set([1, 2, 3]))).toEqual(true)
      expect(compareDeep(new Set(), new Set())).toEqual(true)
      expect(compareDeep(new Set([1, 2]), new Set([1, 2, 3]))).toEqual(false)
      expect(compareDeep(new Set([1, 2, 3]), new Set([1, 2, 4]))).toEqual(false)

      expect(compareDeep(new Set([{ x: 1 }]), new Set([{ x: 1 }]))).toEqual(
        true,
      )
      expect(compareDeep(new Set([{ x: 1 }]), new Set([{ x: 2 }]))).toEqual(
        false,
      )
      expect(
        compareDeep(
          new Set([{ nested: { x: 1 } }]),
          new Set([{ nested: { x: 1 } }]),
        ),
      ).toEqual(true)
    })

    it('should test equality between File objects', () => {
      const file1 = new File(['hello'], 'hello.txt', {
        type: 'text/plain',
        lastModified: 0,
      })
      const file2 = new File(['hello'], 'hello.txt', {
        type: 'text/plain',
        lastModified: 0,
      })
      const fileDiffName = new File(['hello'], 'world.txt', {
        type: 'text/plain',
        lastModified: 0,
      })
      const fileDiffType = new File(['hello'], 'hello.txt', {
        type: 'text/html',
        lastModified: 0,
      })
      const fileDiffSize = new File(['hello world'], 'hello.txt', {
        type: 'text/plain',
        lastModified: 0,
      })

      expect(compareDeep(file1, file2)).toEqual(true)
      expect(compareDeep(file1, fileDiffName)).toEqual(false)
      expect(compareDeep(file1, fileDiffType)).toEqual(false)
      expect(compareDeep(file1, fileDiffSize)).toEqual(false)

      expect(compareDeep({ file: file1 }, { file: file2 })).toEqual(true)
      expect(compareDeep({ file: file1 }, { file: fileDiffName })).toEqual(
        false,
      )
    })

    it('should test equality between objects with Symbol keys', () => {
      const sym = Symbol('id')

      expect(
        compareDeep({ [sym]: 1, name: 'foo' }, { [sym]: 1, name: 'foo' }),
      ).toEqual(true)
      expect(
        compareDeep({ [sym]: 1, name: 'foo' }, { [sym]: 2, name: 'foo' }),
      ).toEqual(false)
      expect(
        compareDeep(
          { [sym]: { nested: true } } as any,
          { [sym]: { nested: true } } as any,
        ),
      ).toEqual(true)
      expect(
        compareDeep(
          { [sym]: { nested: true } } as any,
          { [sym]: { nested: false } } as any,
        ),
      ).toEqual(false)
    })

    it('should compare Temporal values', () => {
      // @ts-ignore cannot find Temporal - implemented in node v26 but missing from Ts 6 unless target is "ESNext.Temporal"
      const temporalNow = Temporal.Now.instant()
      expect(
        // @ts-ignore cannot find Temporal
        compareDeep(temporalNow, Temporal.Now.instant().add({ seconds: 1 })),
      ).toBe(false)
      expect(compareDeep(temporalNow, temporalNow)).toBe(true)
    })

    it('does not delegate to equals() when only one operand exposes it', () => {
      expect(
        compareDeep({ equals: () => true } as unknown, {} as unknown),
      ).toBe(false)

      expect(
        compareDeep({} as unknown, { equals: () => true } as unknown),
      ).toBe(false)
    })

    it('should handle circular references', () => {
      const a: any = { x: 1 }
      a.self = a

      const b: any = { x: 1 }
      b.self = b

      expect(() => compareDeep(a, b)).not.toThrow()
      expect(compareDeep(a, b)).toEqual(true)

      const c: any = { x: 2 }
      c.self = c
      expect(compareDeep(a, c)).toEqual(false)
    })
  })
})
