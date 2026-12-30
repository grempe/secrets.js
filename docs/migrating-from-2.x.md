# Moving from 2.x to 3.0

Version 3.0 of `secrets.js-grempe` is a breaking change. This guide is for code that uses 2.x, or 1.x, which has the same functions and the same share format.

> Version 3.0 is not released. This guide describes it as it is on the `next` branch, and what is here may still change.

There are two things you can do, and most projects will do both, one after the other:

1. **Keep your old shares**, and use them through the `secrets.js-grempe/legacy` entry point. The functions keep their names and results, and a few things around them change. See [Keeping old shares](#keeping-old-shares).
2. **Move to the new share format**, with the functions of the main entry point. A secret can be moved from old shares to new ones when enough old shares are brought together. See [Moving a secret to new shares](#moving-a-secret-to-new-shares).

The [README](../README.md) is the full documentation of 3.0.

## What changes

- **A new share format.** A share of 3.0 is not read by 1.x or 2.x. A share of 1.x or 2.x is read only by the legacy entry point: the main entry point refuses it with `ERR_LEGACY_SHARE`.
- **Shares are checked.** In 2.x, too few shares gave a wrong secret and no error, and so did most changed shares and shares of another secret. In the new format each of these gives an error.
- **Secrets are bytes.** The new functions take and return a `Uint8Array`, where 2.x took and returned hex text.
- **No configuration.** There is no `init`, no `getConfig`, no `setRNG` and no `random`. No function keeps anything from one call to the next.
- **An ES module only**, for Node.js 22.12 or later. There is no global `secrets` object and no file for a classic script element. See [CommonJS](#commonjs).
- **Errors have codes.** Every error the library throws is a `SecretsError` with a `code`. The messages are not those of 2.x.
- **New shares are longer.** With the defaults, a share of a 16-byte secret has 67 characters in 2.x. In 3.0 it has 86 as bare hex, and 98 to 100 with its labels: 98 for shares 1 to 9.

## Which call becomes which

The first column is the call of 2.x, on its `secrets` object. The second is what does the same work in the new share format. The third is what to call to keep working with old shares.

| 2.x | New format: `secrets.js-grempe` | Old shares: `secrets.js-grempe/legacy` |
|---|---|---|
| `secrets.share(secret, numShares, threshold, padLength)` | `split(secret, options)`, with the numbers as the options `shares` and `threshold`. The secret is bytes. `padTo` is in bytes, where `padLength` was in bits: 128 bits are 16 bytes | `share(secretHex, numShares, threshold, options)`, with `padLength` as an option |
| `secrets.combine(shares, at)` | `combine(shares)`. It returns bytes, and throws where 2.x gave a wrong secret | `combine(shares)`. It has no second argument: see below |
| `secrets.newShare(id, shares)` | `newShare(id, shares, options)`. The id is a number from 1 to 255, not a string | `newShare(id, shares)` |
| `secrets.extractShareComponents(share)` | `inspect(share)`, which returns other properties | `extractShareComponents(share)` |
| `secrets.str2hex(str, bytesPerChar)` and `secrets.hex2str(str, bytesPerChar)` | `TextEncoder` and `TextDecoder`, which are part of the platform. See [Text](#text) | `str2hex(str, bytesPerChar)` and `hex2str(hex, bytesPerChar)` |
| `secrets.random(bits)` | `crypto.getRandomValues()`, which is part of the platform. See below | The same |
| `secrets.init(bits, rngType)` | Nothing. The new format has one field size, 8 bits | The option `bits` of `share`. The other functions read the setting from the shares |
| `secrets.setRNG(rng)` | Nothing | Nothing |
| `secrets.getConfig()` | Nothing | Nothing |

The second argument of the 2.x `combine`, `at`, was not in its documentation. `newShare` used it. The legacy `combine` does not have it: call `newShare`.

## What has no equivalent

- **`init` and the `bits` setting.** The new format always works in a field of 8 bits, so a split makes at most 255 shares. The old format allowed 3 to 20 bits, and so up to 1,048,575 shares. If you need more than 255 shares of one secret, the legacy `share` still makes them, in the old format and without the checks of the new one.
- **`setRNG`.** Random bytes come only from `crypto.getRandomValues()` of the platform, and there is no way to supply another source. Where it is missing, or gives only zeros, splitting throws `ERR_NO_RANDOM`.
- **`random`.** Ask the platform. This gives 64 random bits as 16 hex digits, as the `random` of 2.x did for 64:

```ts
import { bytesToHex } from "secrets.js-grempe"

const hex = bytesToHex(crypto.getRandomValues(new Uint8Array(8)))
console.log(hex.length)
// => 16
```

- **`getConfig`.** There is nothing to configure and nothing to ask.

## Changes that are easy to miss

Some code written for 2.x keeps running on the new functions and does the wrong thing, or fails only for some input. Look for these:

- **`combine` returns bytes, not hex text.** Code that joins the result into a string gets the numbers of the bytes with commas between them. Use `bytesToHex`:

```ts
import { bytesToHex, combine, hexToBytes, split } from "secrets.js-grempe"

const shares = split(hexToBytes("00ff10"), { shares: 3, threshold: 2 })
const secret = combine(shares)
console.log(`${secret}`)
// => 0,255,16
console.log(bytesToHex(secret))
// => 00ff10
```

- **`combine` throws.** In 2.x it returned a string for any shares of the right form, right or wrong. Code that showed the result to a person now has to catch a `SecretsError` and say what went wrong. Its `code` tells you: the README lists [the codes](../README.md#errors).
- **`padTo` is in bytes.** A `padLength` of 1024 in 2.x, which is in bits, is a `padTo` of 128.
- **Hex is strict.** `hexToBytes` takes an even number of hex digits. 2.x took any number of them, so a secret of 2.x may have an odd number. Put a `0` in front of such a secret before you convert it.

## Keeping old shares

The legacy entry point has six functions of 2.x: `share`, `combine`, `newShare`, `extractShareComponents`, `str2hex` and `hex2str`. For arguments of the types its declarations give, each returns what 2.1.0 returns. They read the shares that 1.x and 2.x made, and the shares they make are read by 1.x and 2.x.

```ts
import { combine, extractShareComponents, hex2str, newShare, share, str2hex } from "secrets.js-grempe/legacy"

// Two of the three shares that version 2.1.0 made of the text "hi".
const first = "80132afcfe38ac93429cf046bb3f0373b94"
const third = "80356ec4c3883465c7b4c0cbdca0d8b4d71"
console.log(hex2str(combine([first, third])))
// => hi
console.log(JSON.stringify(extractShareComponents(first)))
// => {"bits":8,"id":1,"data":"32afcfe38ac93429cf046bb3f0373b94"}

// A fourth share for that set.
console.log(newShare(4, [first, third]))
// => 804c8861bab1203d0a41b10b1f3e70cecbf

// New shares in the old format, at 10 bits and padded to 256 bits.
// In 2.x this needed a call of init with 10 before the call of share.
const shares = share(str2hex("hi"), 5, 3, { bits: 10, padLength: 256 })
console.log(extractShareComponents(shares[0] ?? "").bits, hex2str(combine(shares.slice(2))))
// => 10 hi
```

What differs from 2.x:

- **Options, not `init`.** `bits` and `padLength` are options of `share`, with the defaults 8 and 128. `combine`, `newShare` and `extractShareComponents` read the number of bits from the shares, as they did in 2.x.
- **`SecretsError`.** Every error the library throws is a `SecretsError` with a `code`. Where 2.1.0 throws, the legacy function throws too, with another message. The legacy entry point exports its six functions only: import the class from the main entry point. Three kinds of error are not the library's, and pass through as they are: one that an object of yours throws when the library reads it, a getter of the options for example; one that `crypto.getRandomValues()` itself throws, in `share`; and the one the engine gives for a result too long to hold.
- **Arguments of the wrong type are refused.** The list of shares must be an array, and the id given to `newShare` a number or a string. 2.x converted some other values: its `combine` returned an empty string for the number 7, where the legacy `combine` throws `ERR_ARGUMENT`. A list of more than 1,048,575 entries is refused as well: that is the most shares the largest field has, so a longer list could only hold shares it holds already.
- **The random source is tested in every call of `share`.** 2.x tested it in `init` and `setRNG`. The legacy `share` draws 16 bytes that it uses for nothing else, and throws `ERR_NO_RANDOM` if all are zero. As in 2.x it also throws once its coefficients hold 128 zero bits in a row, but it counts them within one call, where 2.x counted from one call to the next.
- **The same random bytes are used on every platform**: as many for each coefficient as 2.1.0 draws under Node.js. In a browser 2.1.0 draws four bytes for each coefficient, which this does not follow. It changes which shares a given stream of random bytes gives, and nothing else.

What does not differ: the old share format has no check. Too few shares, a share of another secret or a changed share can give a wrong secret and no error.

```ts
import { SecretsError } from "secrets.js-grempe"
import { combine } from "secrets.js-grempe/legacy"

// Three of the five shares that version 2.1.0 made of a 16-byte key. Three are needed.
const shares = [
    "8015d94e07a534068b7ed232b3486a429793078917edd7fec6a22b61a14c2a0b6fd",
    "8025e526c95e5b0c15802c4c4ae4c66ad3fe9a6096380ba3130e5d424d01fdf7929",
    "80303c68cefb6f0a9efefe7ef9acac28447d9df9a1e59c0db5dcf6b34cfd172c1db",
]
console.log(combine(shares))
// => 000102030405060708090a0b0c0d0e0f

// Two are too few, and give a wrong result without an error.
console.log(combine(shares.slice(0, 2)))
// => 1cd66fd4ca100f19437e8542c01155b08c3212751d3ca75c9463fba3897ef3b1

// Text that is not a share gives an error with a code. The class comes from the main entry point.
try {
    combine([shares[0] ?? "", "not a share"])
} catch (error) {
    if (error instanceof SecretsError) console.log(error.code, error.index)
}
// => ERR_SHARE_FORMAT 1
```

## Moving a secret to new shares

Old shares cannot be turned into new ones one by one. The secret has to be put together and split again, so this needs enough old shares in one place, on a machine you trust.

1. Combine the old shares with the legacy `combine`. It gives the secret as hex text.
2. Make sure it is the right secret, by using it or by comparing it with a copy. The old format cannot tell you: with too few shares or a wrong share it gives a wrong secret.
3. Turn the hex text into the bytes you want to share.
4. Split the bytes with the new `split`.
5. Check that the new shares give the same bytes back, before you hand them out and destroy the old ones.

If the secret was a key, or other hex text, its bytes are the secret:

```ts
import { bytesToHex, combine, hexToBytes, split } from "secrets.js-grempe"
import { combine as combineOld } from "secrets.js-grempe/legacy"

// Three of the five shares that version 2.1.0 made of a 16-byte key. Three are needed.
const oldShares = [
    "8015d94e07a534068b7ed232b3486a429793078917edd7fec6a22b61a14c2a0b6fd",
    "8040b2526aec6bddb1c37a7e77ef1009c62d11bd491bd57b7fa116c6e1358da8818",
    "80556b1c6d495fdb3abda84cc4a77a4b51ae16247ec642d5d973bd37e0c967730ea",
]
const oldHex = combineOld(oldShares)
console.log(oldHex)
// => 000102030405060708090a0b0c0d0e0f

// A secret of 2.x may have an odd number of hex digits. The bytes need an even number.
const key = hexToBytes(oldHex.length % 2 === 0 ? oldHex : `0${oldHex}`)

// The same numbers as before: five shares, of which three are needed.
const newShares = split(key, { shares: 5, threshold: 3 })
console.log(newShares.length, newShares.every((share) => share.startsWith("v3_set")))
// => 5 true

// Check the new shares before the old ones are destroyed.
console.log(bytesToHex(combine(newShares.slice(0, 3))) === oldHex, bytesToHex(combine(newShares.slice(2))) === oldHex)
// => true true

// The memory that held the key can be wiped. The hex text cannot.
key.fill(0)
```

If the secret was text that went through `str2hex`, turn it back into the text first, and then into bytes with `TextEncoder`:

```ts
import { combine, split } from "secrets.js-grempe"
import { combine as combineOld, hex2str } from "secrets.js-grempe/legacy"

// Two of the three shares that version 2.1.0 made of the text "hi".
const oldShares = ["80132afcfe38ac93429cf046bb3f0373b94", "80356ec4c3883465c7b4c0cbdca0d8b4d71"]
const text = hex2str(combineOld(oldShares))
console.log(text)
// => hi

const newShares = split(new TextEncoder().encode(text), { shares: 3, threshold: 2 })
console.log(new TextDecoder().decode(combine(newShares.slice(1))))
// => hi
```

The new shares belong to a new set. A new share and an old share never work together.

## Text

`str2hex` and `hex2str` are in the legacy entry point, unchanged, because a secret that went through `str2hex` can only be read back with `hex2str`. For new shares, use `TextEncoder` and `TextDecoder`, which every platform the library is tested on has. They write text as UTF-8.

The two do not give the same bytes. `str2hex` writes two bytes for each UTF-16 code unit, with the last character first:

```ts
import { bytesToHex } from "secrets.js-grempe"
import { str2hex } from "secrets.js-grempe/legacy"

console.log(str2hex("hi"))
// => 00690068
console.log(bytesToHex(new TextEncoder().encode("hi")))
// => 6869

const bytes = new TextEncoder().encode("né 😀")
console.log(bytes.length, new TextDecoder().decode(bytes))
// => 8 né 😀
```

## CommonJS

Version 3.0 is an ES module, and has no CommonJS build. In an ES module, import the functions by name. There is no default export:

```ts
import { combine, split } from "secrets.js-grempe"
import * as secrets from "secrets.js-grempe"

console.log(secrets.split === split, secrets.combine === combine)
// => true true
```

Code that is CommonJS can stay CommonJS:

- **`require()` works.** The package needs Node.js 22.12 or later, and there `require()` loads an ES module. It returns the exports of the module as an object, so code that called its result `secrets` keeps that name:

```cjs
const secrets = require("secrets.js-grempe")
const legacy = require("secrets.js-grempe/legacy")

const shares = secrets.split(secrets.hexToBytes("00ff10"), { shares: 3, threshold: 2 })
console.log(secrets.bytesToHex(secrets.combine(shares.slice(1))))
// => 00ff10
console.log(typeof legacy.combine, Object.keys(secrets).length)
// => function 10
```

- **`import()` works too**, in every CommonJS file, and gives the same functions:

```cjs
async function main() {
    const { split } = await import("secrets.js-grempe")
    console.log(split === require("secrets.js-grempe").split)
}
main()
// => true
```

This was run with the packed library on Node.js 22.17, 22.18, 22.24, 24.24 and 26.13, and with the built library on 22.12.0 and 22.13.0. On Node.js 22.12 the first `require()` of an ES module makes Node.js print an `ExperimentalWarning`; from 22.13 on it prints nothing.

For TypeScript, the package check runs [Are The Types Wrong](https://github.com/arethetypeswrong/arethetypeswrong.github.io) on the packed library. The types are found with `moduleResolution` set to `node16` from an ES module, and with `bundler`. They are not found with `node10`, the old setting. For `node16` from a file that TypeScript compiles to CommonJS, the tool reports that only a dynamic import is allowed.

A page that loaded `secrets.min.js` of 2.x with a classic script element, and used the global `secrets`, has to load 3.0 as a module. The README describes [the single-file builds](../README.md#the-single-file-builds).

## Support for 2.x and 1.x

After 3.0.0 is released, 2.x gets security fixes for 12 months and 1.x gets none. Until then, 2.x is the supported release. The [security policy](../SECURITY.md) has the details.
