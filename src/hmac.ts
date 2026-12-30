/**
 * HMAC-SHA-256 (RFC 2104, FIPS 198-1). Internal: the package exports nothing
 * from this module.
 *
 * It makes the tag of a payload (specification section 2.3), where the key
 * and the message are both secret. The work depends only on their lengths.
 *
 * @module
 */
import { wipe } from "./bytes.ts"
import { sha256 } from "./sha256.ts"

// The block size of SHA-256, in bytes.
const BLOCK = 64

/**
 * The HMAC-SHA-256 of `message` under `key`: 32 bytes, in an array of its
 * own. A key longer than 64 bytes is hashed first, as the standard says.
 *
 * Its working memory is wiped before it returns. The result is the
 * caller's to wipe.
 */
export function hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array {
    // The key, filled up with zeros to one block.
    const block = new Uint8Array(BLOCK)
    if (key.length > BLOCK) {
        const hashed = sha256(key)
        block.set(hashed)
        wipe(hashed)
    } else {
        block.set(key)
    }
    // H((key XOR opad) || H((key XOR ipad) || message))
    const inner = new Uint8Array(BLOCK + message.length)
    const outer = new Uint8Array(BLOCK + 32)
    for (let i = 0; i !== BLOCK; i++) {
        inner[i] = (block[i] as number) ^ 0x36
        outer[i] = (block[i] as number) ^ 0x5c
    }
    inner.set(message, BLOCK)
    const digest = sha256(inner)
    outer.set(digest, BLOCK)
    const mac = sha256(outer)
    wipe(block)
    wipe(inner)
    wipe(outer)
    wipe(digest)
    return mac
}
