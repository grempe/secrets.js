/**
 * SHA-256 (FIPS 180-4). Internal: the package exports nothing from this
 * module.
 *
 * The library carries its own, because the platform's is asynchronous
 * (`crypto.subtle`) or missing, and no function of this library is
 * asynchronous (specification section 6.1). It hashes the payload, so it
 * keeps to the rule of section 2.5: nothing here branches on the message or
 * uses a byte of it as an index. The one table, the round constants, is
 * read in the same order for every message, and the work depends only on
 * the message's length.
 *
 * @module
 */
import { wipe } from "./bytes.ts"

// The first 32 bits of the fractional parts of the square roots of the
// first 8 primes.
const START = Int32Array.of(
    0x6a09e667,
    0xbb67ae85,
    0x3c6ef372,
    0xa54ff53a,
    0x510e527f,
    0x9b05688c,
    0x1f83d9ab,
    0x5be0cd19,
)

// The first 32 bits of the fractional parts of the cube roots of the first
// 64 primes.
// Int32Array.of(), and not `new Int32Array([...])`: that would ask the list
// for an iterator, which anything loaded before this module can replace.
const ROUND = Int32Array.of(
    0x428a2f98,
    0x71374491,
    0xb5c0fbcf,
    0xe9b5dba5,
    0x3956c25b,
    0x59f111f1,
    0x923f82a4,
    0xab1c5ed5,
    0xd807aa98,
    0x12835b01,
    0x243185be,
    0x550c7dc3,
    0x72be5d74,
    0x80deb1fe,
    0x9bdc06a7,
    0xc19bf174,
    0xe49b69c1,
    0xefbe4786,
    0x0fc19dc6,
    0x240ca1cc,
    0x2de92c6f,
    0x4a7484aa,
    0x5cb0a9dc,
    0x76f988da,
    0x983e5152,
    0xa831c66d,
    0xb00327c8,
    0xbf597fc7,
    0xc6e00bf3,
    0xd5a79147,
    0x06ca6351,
    0x14292967,
    0x27b70a85,
    0x2e1b2138,
    0x4d2c6dfc,
    0x53380d13,
    0x650a7354,
    0x766a0abb,
    0x81c2c92e,
    0x92722c85,
    0xa2bfe8a1,
    0xa81a664b,
    0xc24b8b70,
    0xc76c51a3,
    0xd192e819,
    0xd6990624,
    0xf40e3585,
    0x106aa070,
    0x19a4c116,
    0x1e376c08,
    0x2748774c,
    0x34b0bcb5,
    0x391c0cb3,
    0x4ed8aa4a,
    0x5b9cca4f,
    0x682e6ff3,
    0x748f82ee,
    0x78a5636f,
    0x84c87814,
    0x8cc70208,
    0x90befffa,
    0xa4506ceb,
    0xbef9a3f7,
    0xc67178f2,
)

// A 32-bit word turned right by n bits. `>>>` and not `>>`: the bits that
// come in at the top must be zeros for the other half to fill.
function turn(word: number, n: number): number {
    return (word >>> n) | (word << (32 - n))
}

/**
 * Writes the length in bits of a message of `length` bytes: 8 bytes, high
 * byte first, from position `at` of `view`.
 *
 * The length in bits is 8 times the length. Its high 32 bits are the
 * length divided by 2^29, and `<<` keeps the low 32 bits of the rest. This
 * is a function of its own so that it can be tested for a message of 512
 * MiB or more, where the high bits are not zero, without hashing one.
 */
export function writeBitLength(view: DataView, at: number, length: number): void {
    view.setUint32(at, Math.floor(length / 0x20000000))
    view.setUint32(at + 4, length << 3)
}

/**
 * The SHA-256 digest of `message`: 32 bytes, in an array of its own.
 *
 * Its working memory is wiped before it returns. The digest is the
 * caller's to wipe.
 */
export function sha256(message: Uint8Array): Uint8Array {
    const length = message.length
    // The message, one byte 0x80, zeros, and the length in bits as 8 bytes,
    // high byte first: a whole number of 64-byte blocks.
    const padded = new Uint8Array(64 * Math.ceil((length + 9) / 64))
    const size = padded.length
    padded.set(message)
    padded[length] = 0x80
    const blocks = new DataView(padded.buffer)
    writeBitLength(blocks, size - 8, length)

    const state = new Int32Array(START)
    const w = new Int32Array(64)
    for (let at = 0; at !== size; at += 64) {
        for (let i = 0; i !== 16; i++) w[i] = blocks.getInt32(at + 4 * i)
        // An Int32Array keeps the low 32 bits of what is stored in it, which
        // is addition modulo 2^32.
        for (let i = 16; i !== 64; i++) {
            const x = w[i - 15] as number
            const y = w[i - 2] as number
            const s0 = turn(x, 7) ^ turn(x, 18) ^ (x >>> 3)
            const s1 = turn(y, 17) ^ turn(y, 19) ^ (y >>> 10)
            w[i] = (w[i - 16] as number) + s0 + (w[i - 7] as number) + s1
        }
        let a = state[0] as number
        let b = state[1] as number
        let c = state[2] as number
        let d = state[3] as number
        let e = state[4] as number
        let f = state[5] as number
        let g = state[6] as number
        let h = state[7] as number
        for (let i = 0; i !== 64; i++) {
            const s1 = turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)
            const choice = (e & f) ^ (~e & g)
            const t1 = h + s1 + choice + (ROUND[i] as number) + (w[i] as number)
            const s0 = turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)
            const majority = (a & b) ^ (a & c) ^ (b & c)
            const t2 = s0 + majority
            h = g
            g = f
            f = e
            e = (d + t1) | 0
            d = c
            c = b
            b = a
            a = (t1 + t2) | 0
        }
        state[0] = (state[0] as number) + a
        state[1] = (state[1] as number) + b
        state[2] = (state[2] as number) + c
        state[3] = (state[3] as number) + d
        state[4] = (state[4] as number) + e
        state[5] = (state[5] as number) + f
        state[6] = (state[6] as number) + g
        state[7] = (state[7] as number) + h
    }

    const digest = new Uint8Array(32)
    const words = new DataView(digest.buffer)
    for (let i = 0; i !== 8; i++) words.setInt32(4 * i, state[i] as number)
    wipe(padded)
    wipe(w)
    wipe(state)
    return digest
}
