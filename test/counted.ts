// For the tests that count what an operation reads.
//
// The rule the specification stresses most (sections 2.5 and 4.3) is that
// a comparison looks at all of its input: it does not stop at the first
// byte that settles the answer. A comparison that stops early gives the
// same answers as one that does not, so no test of results can tell them
// apart. These wrappers can: they count each read.

/**
 * `array` behind a proxy that counts how often each of its indices is read.
 * Everything else the proxy is asked for is the array's own, and a method
 * works on the array itself, so a read through `subarray()` or `set()` is
 * not counted.
 */
export function counted<T extends Uint8Array | Int32Array>(array: T): { proxy: T; reads: number[] } {
    const reads = Array.from({ length: array.length }, () => 0)
    const proxy = new Proxy(array, {
        get(target, key) {
            if (typeof key === "string" && /^\d+$/.test(key) && Number(key) < reads.length) {
                reads[Number(key)] = (reads[Number(key)] as number) + 1
            }
            const value = Reflect.get(target, key, target) as unknown
            return typeof value === "function" ? (value.bind(target) as unknown) : value
        },
    })
    return { proxy, reads }
}

/**
 * Something that answers `charCodeAt()` as `text` does and counts how often
 * each position is asked for. It is not a string: it is for the internal
 * functions that read text by `charCodeAt()` and by nothing else.
 */
export function countedText(text: string): { text: string; reads: number[] } {
    const reads = Array.from({ length: text.length }, () => 0)
    const reader = {
        length: text.length,
        charCodeAt(at: number): number {
            if (at < reads.length) reads[at] = (reads[at] as number) + 1
            return text.charCodeAt(at)
        },
    }
    return { text: reader as unknown as string, reads }
}

/** `length` counts that are all `times`. */
export function each(length: number, times = 1): number[] {
    return Array.from({ length }, () => times)
}
