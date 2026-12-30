import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { hmacSha256 } from "../src/hmac.ts"
import { sha256, writeBitLength } from "../src/sha256.ts"
import { bytesFromHex } from "./conformance/random.ts"

const ascii = (text: string): Uint8Array => Uint8Array.from(text, (character) => character.charCodeAt(0))
const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
const filled = (length: number, byte: number): Uint8Array => new Uint8Array(length).fill(byte)
const counting = (length: number): Uint8Array => Uint8Array.from({ length }, (_, i) => i)

// A copy in a buffer of its own: what crypto.subtle is given must not be a
// view of shared memory.
const own = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(bytes)

describe("SHA-256", () => {
    // The examples of FIPS 180-4, from NIST's "SHA-256 example values".
    it.each([
        ["the empty message", "", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
        ["abc", "abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
        [
            "the 448-bit message, which needs a second block for its length",
            "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
        ],
        [
            "the 896-bit message",
            "abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu",
            "cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1",
        ],
    ])("gives the published digest of %s", (_, message, digest) => {
        expect(hex(sha256(ascii(message)))).toBe(digest)
    })

    // A fraction of a second, and many times that when the mutation tests
    // run it on instrumented code.
    it("gives the published digest of one million times the letter a", { timeout: 120_000 }, () => {
        expect(hex(sha256(filled(1_000_000, 0x61)))).toBe(
            "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0",
        )
    })

    // The lengths on each side of where the padding takes another block.
    it.each([
        [55, "9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318"],
        [56, "b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a"],
        [63, "7d3e74a05d7db15bce4ad9ec0658ea98e3f06eeecf16b4c6fff2da457ddc2f34"],
        [64, "ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb"],
        [119, "31eba51c313a5c08226adf18d4a359cfdfd8d2e816b13f4af952f7ea6584dcfb"],
        [120, "2f3d335432c70b580af0e8e1b3674a7c020d683aa5f73aaaedfdc55af904c21c"],
    ])("gives the digest Node gives for %i times the letter a", (length, digest) => {
        expect(hex(sha256(filled(length, 0x61)))).toBe(digest)
    })

    it("returns 32 bytes in an array of its own, and leaves the message as it was", () => {
        const message = ascii("abc")
        const first = sha256(message)
        const second = sha256(message)
        expect(first).toBeInstanceOf(Uint8Array)
        expect(first.length).toBe(32)
        expect(first).not.toBe(second)
        expect(first.buffer).not.toBe(second.buffer)
        expect(first.buffer.byteLength).toBe(32)
        expect(hex(first)).toBe(hex(second))
        expect([...message]).toEqual([0x61, 0x62, 0x63])
    })

    it("hashes a view of a larger buffer as the bytes it shows", () => {
        const all = ascii("xxabcxx")
        expect(hex(sha256(all.subarray(2, 5)))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    })

    it("agrees with the platform's SHA-256 on every length from 0 to 200", async () => {
        for (let length = 0; length <= 200; length++) {
            const message = Uint8Array.from({ length }, (_, i) => (i * 131 + length) & 255)
            const expected = new Uint8Array(await crypto.subtle.digest("SHA-256", own(message)))
            expect(hex(sha256(message)), `length ${length}`).toBe(hex(expected))
        }
    })

    it("agrees with the platform's SHA-256 on generated messages", async () => {
        await fc.assert(
            fc.asyncProperty(fc.uint8Array({ maxLength: 1000 }), async (message) => {
                const expected = new Uint8Array(await crypto.subtle.digest("SHA-256", own(message)))
                expect(hex(sha256(message))).toBe(hex(expected))
            }),
        )
    })
})

// The last 8 bytes of a padded message are its length in bits. The first 4
// of them are zero for every message of less than 512 MiB, so no test that
// hashes a message can see whether they are worked out correctly. The
// function that writes them is tested here by itself.
describe("the length in bits that ends a padded message", () => {
    const written = (length: number): string => {
        const bytes = new Uint8Array(12).fill(0xee)
        writeBitLength(new DataView(bytes.buffer), 2, length)
        return hex(bytes)
    }
    // The same number, worked out with whole numbers of any size.
    const expected = (length: number): string => `eeee${(BigInt(length) * 8n).toString(16).padStart(16, "0")}eeee`

    it("is 8 times the length in bytes, as 8 bytes with the high byte first, at the place asked for", () => {
        expect(written(0)).toBe("eeee0000000000000000eeee")
        expect(written(1)).toBe("eeee0000000000000008eeee")
        expect(written(3)).toBe("eeee0000000000000018eeee")
        expect(written(0x1fff_ffff)).toBe("eeee00000000fffffff8eeee")
    })

    it("carries into the high 4 bytes from 512 MiB on", () => {
        expect(written(0x2000_0000)).toBe("eeee0000000100000000eeee")
        expect(written(0x2000_0001)).toBe("eeee0000000100000008eeee")
        expect(written(0x3fff_ffff)).toBe("eeee00000001fffffff8eeee")
        expect(written(0xffff_ffff)).toBe("eeee00000007fffffff8eeee")
        expect(written(0x1_0000_0000)).toBe("eeee0000000800000000eeee")
        // The longest array there can be is far shorter than this.
        expect(written(2 ** 50 + 5)).toBe("eeee0020000000000028eeee")
    })

    it("agrees with whole-number arithmetic for lengths around every power of two up to 2^50", () => {
        for (let power = 0; power <= 50; power++) {
            for (const length of [2 ** power - 1, 2 ** power, 2 ** power + 1, 3 * 2 ** power + 7]) {
                expect(written(length), `${length}`).toBe(expected(length))
            }
        }
    })
})

describe("HMAC-SHA-256", () => {
    // RFC 4231, section 4: test cases 1 to 4, 6 and 7 in full, and 5, which
    // the RFC gives cut to 128 bits.
    it.each([
        [
            "test case 1",
            filled(20, 0x0b),
            ascii("Hi There"),
            "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7",
        ],
        [
            "test case 2, a key shorter than the digest",
            ascii("Jefe"),
            ascii("what do ya want for nothing?"),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
        ],
        [
            "test case 3",
            filled(20, 0xaa),
            filled(50, 0xdd),
            "773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe",
        ],
        [
            "test case 4",
            bytesFromHex("0102030405060708090a0b0c0d0e0f10111213141516171819"),
            filled(50, 0xcd),
            "82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b",
        ],
        [
            "test case 5, the first 128 bits",
            filled(20, 0x0c),
            ascii("Test With Truncation"),
            "a3b6167473100ee06e0c796c2955552b",
        ],
        [
            "test case 6, a key longer than a block",
            filled(131, 0xaa),
            ascii("Test Using Larger Than Block-Size Key - Hash Key First"),
            "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54",
        ],
        [
            "test case 7, a key and a message longer than a block",
            filled(131, 0xaa),
            ascii(
                "This is a test using a larger than block-size key and a larger than block-size data. " +
                    "The key needs to be hashed before being used by the HMAC algorithm.",
            ),
            "9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2",
        ],
    ])("gives the published result of RFC 4231 %s", (_, key, message, mac) => {
        expect(hex(hmacSha256(key, message)).slice(0, mac.length)).toBe(mac)
    })

    // A key of exactly one block is used as it is; one byte more and it is
    // hashed first.
    it.each([
        [64, "6ab541b4869dca71c4ca11d8bb1b02533b789a557583161429292c7404bc21f6"],
        [65, "dfbffee4671bad00ed5d1e1999d55ed3b0cc774ac357f9ebf649c1612414fcec"],
    ])("gives the result Node gives for a key of %i bytes", (length, mac) => {
        expect(hex(hmacSha256(counting(length), ascii("abc")))).toBe(mac)
    })

    it("returns 32 bytes in an array of its own, and leaves the key and the message as they were", () => {
        const key = ascii("Jefe")
        const message = ascii("what do ya want for nothing?")
        const mac = hmacSha256(key, message)
        expect(mac).toBeInstanceOf(Uint8Array)
        expect(mac.length).toBe(32)
        expect(mac.buffer.byteLength).toBe(32)
        expect(hex(key)).toBe("4a656665")
        expect(hex(message)).toBe(hex(ascii("what do ya want for nothing?")))
    })

    it("agrees with the platform's HMAC on generated keys and messages", async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.uint8Array({ minLength: 1, maxLength: 150 }),
                fc.uint8Array({ maxLength: 300 }),
                async (key, message) => {
                    const imported = await crypto.subtle.importKey(
                        "raw",
                        own(key),
                        { name: "HMAC", hash: "SHA-256" },
                        false,
                        ["sign"],
                    )
                    const expected = new Uint8Array(await crypto.subtle.sign("HMAC", imported, own(message)))
                    expect(hex(hmacSha256(key, message))).toBe(hex(expected))
                },
            ),
        )
    })
})
