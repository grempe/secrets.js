# secrets.js

[Shamir's secret sharing](https://en.wikipedia.org/wiki/Shamir%27s_secret_sharing) for JavaScript and TypeScript. A secret is split into shares, and a number of them that you choose, the threshold, is needed to get the secret back.

> **This is the `next` branch, where version 3.0 is being built.** Version 3.0 is not released, and what is here may still change. This page documents 3.0 as it is on this branch. The released version is 2.x, and its documentation is the [README on the `main` branch](https://github.com/grempe/secrets.js/tree/main#readme).

- [What it protects, and what it does not](#what-it-protects-and-what-it-does-not)
- [Install](#install)
- [Quick start](#quick-start)
- [The functions](#the-functions)
- [A share as text](#a-share-as-text)
- [Copying a share](#copying-a-share)
- [Splitting a share again](#splitting-a-share-again)
- [Errors](#errors)
- [Platforms](#platforms)
- [Speed](#speed)
- [Old shares: the legacy entry point](#old-shares-the-legacy-entry-point)
- [The single-file builds](#the-single-file-builds)
- [Version 3.0 and this branch](#version-30-and-this-branch)
- [Working on this branch](#working-on-this-branch)

## What it protects, and what it does not

What version 3.0 does:

- **Fewer shares than the threshold show nothing of the secret.** This does not depend on how much computing power someone has. It does depend on the random generator of the platform being sound.
- **A wrong share gives an error, not a wrong secret.** A share that was mistyped, cut short or changed, shares of different splits, and too few shares are all refused.
- **The shares do not say how many are needed**, unless you ask for that when you split.

What it does not do:

- **The threshold number of holders, together, have the secret.** That is what the threshold means.
- **Whoever splits the secret is trusted**, and so is the machine it is split on. Nothing lets a holder check that the shares were made honestly.
- **Any one holder can make a recovery fail**, by giving a changed share with a correct check. The error cannot say whose share it was.
- **Someone who sees the other shares before giving their own** can work out the secret alone, and can then make a false share that is accepted.
- **Holders of two or more shares who change them together** can, when the threshold is 3 or more, have `newShare` make a share that fails later. Give `newShare` every share you have, and test a new share together with shares that were not used to make it.
- **Some things are in the open.** Every share shows which set it belongs to and its own number. `split` numbers its shares from 1, so share 5 of a split shows that at least 5 were made. The length of a share shows the length of the secret, up to the next multiple of `padTo`.
- **The random generator of the platform is not judged.** The library refuses one that gives only zeros, and cannot tell a weak one from a strong one.
- **JavaScript gives no guarantee about timing or about erased memory.** Up to the decision to accept or refuse the shares, `combine` and `newShare` do the same work whatever the shares hold, and the main entry point wipes its own copies of the secret. The shares themselves are strings, which cannot be wiped.
- **It is not for large data.** A secret is at most 65,520 bytes. To share something bigger, encrypt it and split the key.

[Section 7 of the specification](docs/specification.md#7-what-is-and-is-not-protected) has the full list, with the numbers. Read it before relying on 3.0.

## Install

Version 3.0 is not on npm yet. Today this command installs 2.x, which was 2.1.0 on 2026-12-30:

```bash
npm install secrets.js-grempe
```

- The documentation of 2.x is the [README on the `main` branch](https://github.com/grempe/secrets.js/tree/main#readme).
- [Moving from 2.x to 3.0](docs/migrating-from-2.x.md) says what changes for code that uses 2.x, and how to move a secret from old shares to new ones.
- The [changelog](CHANGELOG.md) has what changed in each version, and what has changed on this branch.

What 3.0 needs:

- **An ES module loader.** The package is an ES module with type declarations, and has no CommonJS build. On Node.js, `require()` loads it too: the guide for moving from 2.x has [the details](docs/migrating-from-2.x.md#commonjs).
- **Node.js 22.12 or later**, a browser, Deno, Bun or Cloudflare Workers. [Platforms](#platforms) says what was tested where.
- **`crypto.getRandomValues()`**, for `split` and for `share` of the legacy entry point. The library uses nothing else of the platform, and has no dependencies.

## Quick start

```ts
import { combine, SecretsError, split } from "secrets.js-grempe"

// A secret is bytes. This one is the bytes of a short text.
const secret = new TextEncoder().encode("correct horse battery staple")

// Five shares. Any three of them give the secret back.
const shares = split(secret, { shares: 5, threshold: 3 })
console.log(shares.length, shares.every((share) => share.length === 130))
// => 5 true

// The last three, then three others in another order.
console.log(new TextDecoder().decode(combine(shares.slice(2))))
// => correct horse battery staple
console.log(new TextDecoder().decode(combine([...shares.slice(0, 2), ...shares.slice(4)].reverse())))
// => correct horse battery staple

// Two shares are too few. These shares do not say how many are needed,
// so the error does not say it either.
try {
    combine(shares.slice(0, 2))
} catch (error) {
    if (error instanceof SecretsError) console.log(error.code)
}
// => ERR_COMBINE_FAILED
```

Each share is a line of text, of 130 characters here. Give each to a different person or place.

## The functions

The main entry point, `secrets.js-grempe`, has nine functions, and the class `SecretsError` of the errors it throws. An error that is not the library's own passes through as it is: [Errors](#errors) names the three kinds. Old shares, made by 1.x or 2.x, have [an entry point of their own](#old-shares-the-legacy-entry-point).

What holds for all nine:

- No function is asynchronous, and none keeps anything from one call to the next.
- A wrong argument gives a `SecretsError`. Its code is `ERR_ARGUMENT`, or one of the codes for a share when the argument should be a share and is not. [Errors](#errors) lists the codes.
- An option that is left out, or is `undefined`, takes its default. An option of the wrong type is refused, `null` too. An option the function does not know is not read.
- A number must be a whole number of the type number: 3 is accepted, 2.5 and the string `"3"` are not.
- Bytes are a `Uint8Array`. A Node.js `Buffer` is one, and is accepted. The library works on its own copy, and does not change what it is given.

### `split(secret, options)`

Splits a secret into shares. Returns an array of strings: the shares, in the order of their numbers, 1 to `shares`.

| Argument or option | | |
|---|---|---|
| `secret` | required | A `Uint8Array` of 1 to 65,520 bytes. With a `padTo` that does not divide 65,536 the longest is shorter: see below |
| `shares` | required | How many shares to make: a whole number from `threshold` to 255 |
| `threshold` | required | How many shares are needed to get the secret back: a whole number from 2 to 255 |
| `padTo` | default 16 | Hides the length of the secret up to the next multiple of this many bytes: a whole number from 1 to 1024. With 1 the length is not hidden |
| `showThreshold` | default `false` | `true` writes the threshold on every share, in the open. See [A share as text](#a-share-as-text) |
| `labels` | default `true` | `true` writes the labelled form of a share, `false` writes bare hex. See [A share as text](#a-share-as-text) |

- The secret, 16 bytes that the library adds to it, and the padding must fit in 65,536 bytes together. So the longest secret is 65,520 bytes with the default `padTo`, and fewer with a `padTo` that does not divide 65,536: 64,984 bytes with a `padTo` of 1000.
- With the defaults, shares 1 to 9 of a secret of up to 16 bytes have 98 characters each, those of a secret of 17 to 32 bytes have 130, and every 16 bytes more add 32 characters. The number of a share is written in its label, so shares 10 to 99 are one character longer and shares 100 to 255 two. As bare hex, all shares of one split have the same length.
- The random bytes come from `crypto.getRandomValues()`.

Errors: `ERR_ARGUMENT` for a wrong argument, before any random byte is drawn. `ERR_NO_RANDOM` if the platform has no `crypto.getRandomValues()`, or if the first 11 bytes it gives are all zero, which is what a stub that fills nothing gives.

### `combine(shares)`

Gets the secret back from its shares. Returns a new `Uint8Array` with the secret.

- `shares` is an array of 1 to 255 strings. The shares may be in either text form, in any order, and the same share may be there more than once.
- Every share is decoded and checked before any is used.
- Every share that is given is used. With more shares than the threshold, each must fit the others, and one that does not makes the call fail.
- The array that is returned is yours. Fill it with zeros when you no longer need it.

Errors: `ERR_ARGUMENT` if `shares` is not an array of 1 to 255 entries. For an entry that is not a share of this format: `ERR_SHARE_FORMAT`, `ERR_SHARE_INCOMPLETE`, `ERR_SHARE_VERSION`, `ERR_SHARE_CHECKSUM` or `ERR_LEGACY_SHARE`, with the position of the entry as `index`. `ERR_SHARE_MISMATCH` for shares of different splits. `ERR_TOO_FEW_SHARES` for one share alone, or for fewer shares than they show are needed. `ERR_COMBINE_FAILED` for shares that do not make a valid secret.

### `newShare(id, shares, options)`

Makes another share of a set, from enough of its shares, without changing the others. Returns the share as a string.

- `id` is the number of the share to make, a whole number from 1 to 255. With the number of a share that already exists, the result is that share again.
- `shares` is as for `combine`: at least the threshold number of shares of the set.
- `options` may hold `labels`, as for `split`. The new share shows the threshold exactly when the shares it was made from show it.
- The new share can be used in place of any other share of the set.
- Give it every share you have, and then test the new share together with shares that were not used to make it. [What it protects, and what it does not](#what-it-protects-and-what-it-does-not) says why.

Errors: `ERR_ARGUMENT` for a wrong `id` or option, before the shares are looked at. Otherwise as `combine`.

```ts
import { combine, inspect, newShare, SecretsError, split } from "secrets.js-grempe"

const secret = new Uint8Array([1, 2, 3, 4])
const shares = split(secret, { shares: 5, threshold: 3, showThreshold: true })

// A sixth share, made from three of the five.
const sixth = newShare(6, shares.slice(0, 3))
console.log(JSON.stringify(inspect(sixth)).replace(/"setId":"[0-9a-f]{8}"/, '"setId":"(8 hex digits)"'))
// => {"format":"v3","id":6,"setId":"(8 hex digits)","threshold":3,"dataBytes":32}

// It works with two shares that were not used to make it.
console.log(combine([sixth, ...shares.slice(3)]).join(" "))
// => 1 2 3 4

// These shares show their threshold, so too few of them give a more exact error.
try {
    combine([sixth, ...shares.slice(4)])
} catch (error) {
    if (error instanceof SecretsError) console.log(error.code, error.needed, error.given)
}
// => ERR_TOO_FEW_SHARES 3 2
```

### `inspect(share)`

Reads what one share says about itself. Returns an object with:

- `format`: always the string `"v3"`.
- `id`: the number of the share, 1 to 255.
- `setId`: 8 hex digits that are the same in every share of one split.
- `threshold`: the threshold, only if the share shows it. Otherwise the property is absent.
- `dataBytes`: the length of the data of the share in bytes: the secret, 16 bytes more, and the padding.

It checks the form of the share and its check, and nothing else. A threshold it returns is what the share claims: only a `combine` that succeeds verifies it.

Errors: `ERR_SHARE_FORMAT`, `ERR_SHARE_INCOMPLETE`, `ERR_SHARE_VERSION`, `ERR_SHARE_CHECKSUM` or `ERR_LEGACY_SHARE`, without `index`. Something that is not a string gives `ERR_SHARE_FORMAT`.

### `normalizeShare(share, options)`

Checks one share, as `inspect` does, and returns it as the library writes it: in lower case, with no spaces or other ignored characters. `options` may hold `labels`: `true`, the default, gives the labelled form, and `false` gives bare hex. So it also converts a share from one text form to the other.

Errors: `ERR_ARGUMENT` for a wrong option. Otherwise as `inspect`.

### `shareToBytes(share)` and `bytesToShare(bytes, options)`

Convert one share between its text and its bytes, checking it as `inspect` does. A share is 28 to 65,547 bytes, and one of up to 65,520 bytes can be split again: see [Splitting a share again](#splitting-a-share-again). `options` may hold `labels`, as for `normalizeShare`.

Errors of `shareToBytes`: as `inspect`. Errors of `bytesToShare`: `ERR_ARGUMENT` for something that is not a `Uint8Array`, or a wrong option. `ERR_SHARE_FORMAT` for bytes of a length no share has, `ERR_SHARE_VERSION`, `ERR_SHARE_CHECKSUM`, and `ERR_SHARE_FORMAT` again for bytes that show a threshold of 1 or have the number 0.

### `hexToBytes(hex)` and `bytesToHex(bytes)`

Convert between hex text and bytes. They are there because secrets are bytes, and 2.x took and returned hex.

- `hexToBytes` takes an even number of hex digits, in either case, and nothing else: spaces are not ignored. An empty string gives no bytes.
- `bytesToHex` writes lower case.

Errors: `ERR_ARGUMENT` for a wrong argument. Neither has a limit of its own on the size of its input.

## A share as text

A share can be written in two forms. `split`, `newShare`, `normalizeShare` and `bytesToShare` write the labelled form unless `labels` is `false`. Every function that reads a share reads both, and one list may hold both.

- **The labelled form** is `v3_set<id-of-the-set>_share<number>_<hex-digits>_end`. A person can see which set a share belongs to, which share of it this is, and that the end is there.
- **The bare form** is hex digits only. It always starts with `03`. It is shorter: by 12 characters for shares 1 to 9 of a split that does not show its threshold.

Both hold the same bytes. This is share 1 of the worked example in section 5 of the specification, in both forms:

```ts
import { combine, inspect, normalizeShare, SecretsError } from "secrets.js-grempe"

const labelled = "v3_set57108747_share1_c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9_end"
const bare = normalizeShare(labelled, { labels: false })
console.log(bare)
// => 03000157108747c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9
console.log(JSON.stringify(inspect(bare)))
// => {"format":"v3","id":1,"setId":"57108747","dataBytes":32}

// One list may hold both forms.
const second = "0300025710874701a8936dbba9e58ac47fceb7cdd7721821370c5947d59e962359d0d1becdd8d36cfa2efa"
console.log(combine([second, labelled]).length)
// => 16

// One wrong digit is found. The error says which share of the list it is in.
try {
    combine([second, bare.replace("c720", "c721")])
} catch (error) {
    if (error instanceof SecretsError) console.log(error.code, error.index)
}
// => ERR_SHARE_CHECKSUM 1

// The labels are checked as the digits are.
try {
    inspect(labelled.replace("share1", "share7"))
} catch (error) {
    if (error instanceof SecretsError) console.log(error.code)
}
// => ERR_SHARE_CHECKSUM
```

### What `showThreshold` shows

By default a share does not say how many shares are needed, and fewer shares than the threshold do not show it either. The price is a less exact error: too few shares cannot be told from a wrong share, and both give `ERR_COMBINE_FAILED`. Only one share alone gives `ERR_TOO_FEW_SHARES`.

With `showThreshold` set to `true`, every share of the split says it:

- The labelled form has one more part, for example `need3`, before the hex digits. The bare form has the threshold in its second byte.
- Anyone who sees one share knows how many are needed.
- Too few shares give `ERR_TOO_FEW_SHARES`, with the number `needed` and the number `given`.
- `inspect` returns it as `threshold`.

The threshold a share shows is what that share claims. Anyone can write another number on a share and work out its check again. Only a `combine` that succeeds verifies the threshold, and a set whose shown threshold was changed is refused then.

## Copying a share

People copy shares by hand, by mail and on paper. A reader of a share allows what cannot hurt, and refuses the rest.

What may change without harm:

- **Upper and lower case.** Every letter may be in either case.
- **Spaces, tabs and line breaks**, anywhere, also in the middle. A long share may be written on several lines, or in groups.
- **Invisible characters that programs add**: the soft hyphen, zero-width characters, the marks for the direction of text, and the byte order mark. With the white space these are 43 characters, which section 2.2 of the specification lists.

What is refused. Which code a damaged share gives depends on where the damage is, and all of these mean that the share was not copied correctly:

- **Any other character**, in most places with `ERR_SHARE_FORMAT`: a hyphen, quotation marks around the share, a `0x` in front, a letter that is not a hex digit.
- **A wrong, missing or added digit**, in most places with `ERR_SHARE_CHECKSUM`, or with `ERR_SHARE_FORMAT` when the number of digits that is left is one no share has.
- **A labelled share that lost its end, or has something after it**, with `ERR_SHARE_INCOMPLETE`. This is why the labelled form ends with `_end`.
- **Damage at the very start of a share** can give two other codes, because the start says what kind of share the text is. A share that lost its first character, and a share with a digit from 3 to 9 or a letter from a to k put in front of it, give `ERR_LEGACY_SHARE`: the text then starts as a share of 1.x or 2.x does, and the message says "looks like". A change in the version, which is the `03` of a bare share and the `v3` of a labelled one, can give `ERR_SHARE_VERSION`.
- **A label with a number no share has**, such as a share number of 0, with `ERR_SHARE_FORMAT`.
- **Text of more than 262,188 characters**, with `ERR_SHARE_FORMAT`.

A changed share is found, and the error says which share of the list it is, but the library does not repair it.

```ts
import { inspect, normalizeShare, SecretsError } from "secrets.js-grempe"

const share = "v3_set57108747_share1_c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9_end"

// Upper case, in groups of ten on several lines, with a soft hyphen and a byte order mark.
const copied = `\uFEFF${share.toUpperCase().replace(/(.{10})/g, "$1 \n")}\u00AD`
console.log(copied === share, normalizeShare(copied) === share)
// => false true

function codeOf(text: string): string {
    try {
        inspect(text)
    } catch (error) {
        if (error instanceof SecretsError) return error.code
    }
    return "no error"
}

console.log(codeOf(`"${share}"`), codeOf(share.replace("_share1_", "-share1-")))
// => ERR_SHARE_FORMAT ERR_SHARE_FORMAT
console.log(codeOf(share.replace("c720", "c72o")), codeOf(share.replace("c720", "c7200")))
// => ERR_SHARE_FORMAT ERR_SHARE_FORMAT
console.log(codeOf(share.replace("c720", "c721")), codeOf(share.replace("c720", "c72000")))
// => ERR_SHARE_CHECKSUM ERR_SHARE_CHECKSUM
console.log(codeOf(share.slice(0, 60)), codeOf(`${share}.`))
// => ERR_SHARE_INCOMPLETE ERR_SHARE_INCOMPLETE
console.log(codeOf(share.slice(1)), codeOf(`5. ${share}`), codeOf(share.replace("v3", "v4")))
// => ERR_LEGACY_SHARE ERR_LEGACY_SHARE ERR_SHARE_VERSION
console.log(codeOf(share.replace("share1", "share0")))
// => ERR_SHARE_FORMAT
```

## Splitting a share again

A share can itself be split, so that one of the holders is a group. Convert the share to bytes, and split those:

```ts
import { bytesToShare, combine, shareToBytes, split } from "secrets.js-grempe"

const key = crypto.getRandomValues(new Uint8Array(16))

// Any 2 of these 3 give the key back.
const [first = "", , third = ""] = split(key, { shares: 3, threshold: 2 })

// The first goes to a group of 5, of whom any 3 can rebuild it.
const group = split(shareToBytes(first), { shares: 5, threshold: 3 })
console.log(first.length, group.map((share) => share.length).join(" "))
// => 98 162 162 162 162 162

// Three of the group rebuild the first share. With the third share that gives the key.
const rebuilt = bytesToShare(combine(group.slice(2)))
console.log(rebuilt === first)
// => true
console.log(combine([third, rebuilt]).every((byte, at) => byte === key[at]))
// => true
```

- Nothing in the format is special to this. Any share of up to 65,520 bytes can be split again, to any depth.
- Each tier makes the shares longer: by 32 bytes, which are 64 characters, with the default `padTo`.
- Each tier has its own threshold and its own set id, and is checked on its own. A wrong share of the group is refused when the group is combined.

## Errors

Every error of the library's own is a `SecretsError`. It is an `Error`, its `name` is `SecretsError`, and its `code` is one of these:

| Code | Meaning |
|---|---|
| `ERR_ARGUMENT` | An argument of the wrong type or out of range. In the main entry point this includes an empty list of shares, a list of more than 255, and one string where a list is expected |
| `ERR_NO_RANDOM` | `crypto.getRandomValues()` is missing, or gave only zeros. Thrown by `split`, and by `share` of the legacy entry point, when they are called. Combining needs no random bytes |
| `ERR_SHARE_FORMAT` | The text is not a share. Has `index` |
| `ERR_SHARE_INCOMPLETE` | A labelled share that does not end with `_end`: it was cut off, or something follows it. Has `index` |
| `ERR_SHARE_VERSION` | A share of a version this library does not know. Has `index` |
| `ERR_SHARE_CHECKSUM` | The share was damaged or mistyped. Has `index` |
| `ERR_LEGACY_SHARE` | The text looks like a share of 1.x or 2.x. Use the legacy entry point for it. Has `index` |
| `ERR_SHARE_MISMATCH` | The shares are not from the same split |
| `ERR_TOO_FEW_SHARES` | Fewer different shares than they show are needed, with `needed` and `given`. Or one share alone of a set that does not show its threshold, with `given` only |
| `ERR_COMBINE_FAILED` | The shares do not make a valid secret: there are too few of them, one was altered, or they do not belong together. The error does not say which |

- `index` is the position in the list of the first share that is wrong, counted from 0. An error from a function that takes one share has no `index`.
- `needed` and `given` are numbers of different shares. `needed` is what the shares claim.
- A property that does not apply is absent from the error.
- No message holds any part of a share or of a secret. Test the `code`, not the message.
- Errors that are not the library's pass through unchanged. There are three kinds: one that an object of yours throws when the library reads it, a getter for example; one that `crypto.getRandomValues()` itself throws; and whatever the platform throws when a text or an array would be too large for it, which `hexToBytes`, `bytesToHex` and the legacy functions can meet on input of hundreds of megabytes.

```ts
import { combine, SecretsError } from "secrets.js-grempe"

function recover(shares: string[]): string {
    try {
        return `the secret has ${combine(shares).length} bytes`
    } catch (error) {
        if (!(error instanceof SecretsError)) throw error
        switch (error.code) {
            case "ERR_SHARE_FORMAT":
            case "ERR_SHARE_INCOMPLETE":
            case "ERR_SHARE_CHECKSUM":
                return `share ${(error.index ?? 0) + 1} of the list was not copied correctly`
            case "ERR_TOO_FEW_SHARES":
                return error.needed === undefined ? "one share is not enough" : `${error.needed} shares are needed`
            default:
                return error.code
        }
    }
}

const first = "v3_set57108747_share1_c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9_end"
const second = "v3_set57108747_share2_01a8936dbba9e58ac47fceb7cdd7721821370c5947d59e962359d0d1becdd8d36cfa2efa_end"
console.log(recover([first, second]))
// => the secret has 16 bytes
console.log(recover([first, second.slice(0, 80)]))
// => share 2 of the list was not copied correctly
console.log(recover([first]))
// => one share is not enough
console.log(recover([first, "80132afcfe38ac93429cf046bb3f0373b94"]))
// => ERR_LEGACY_SHARE
```

## Platforms

| Platform | What runs on it | Where |
|---|---|---|
| Node.js 22, 24 and 26 | The whole test suite, with the 372 test vectors of the format | GitHub Actions, on Linux |
| Chromium, Firefox and WebKit | The tests that do not need Node.js itself, with the 372 vectors | GitHub Actions, on Linux, in the builds that Playwright installs |
| Cloudflare Workers | The same tests, in the Workers runtime | GitHub Actions, on Linux |
| Deno and Bun | A smaller script: the 372 vectors, the arithmetic and the legacy entry point | GitHub Actions, on Linux |
| Hermes, the engine of React Native | The same script | Only on a developer's machine, after `npm run build:hermes` |

- The versions of Deno and Bun that the checks use are pinned in [.tool-versions](.tool-versions). The tests on Node.js 22, 24 and 26 use the newest release of each.
- Node.js 22.12.0, the oldest version the package allows, cannot run the test suite's tools. The smaller script was run on it once, on a developer's machine, with the 372 vectors, and so was the built library.
- Hermes alone has no `crypto` object, so `split` throws `ERR_NO_RANDOM` there, and the script checks that it does. An application has to supply `crypto.getRandomValues()`. The library was not run inside a React Native application.
- The package is also built into a small application with webpack, Vite, esbuild and Rollup, and each build is run.

## Speed

Ordinary use takes a few hundredths of a millisecond. The functions are synchronous, so a very large call blocks until it is done.

Measured with `npm run benchmark` on an Apple M3 Max with Node.js 26.13. "Combine" is from exactly the threshold number of shares:

| Secret | Shares | Split | Combine |
|---|---|---|---|
| 32 bytes | 3 of 5 | 0.022 ms | 0.017 ms |
| 32 bytes | 10 of 20 | 0.075 ms | 0.046 ms |
| 32 bytes | 128 of 255 | 2.6 ms | 0.96 ms |
| 1 KiB | 50 of 100 | 6.8 ms | 2.3 ms |
| 65,520 bytes, the longest | 3 of 5 | 5.2 ms | 3.5 ms |
| 65,520 bytes | 50 of 100 | 0.41 s | 0.14 s |
| 65,520 bytes | 128 of 255 | 2.4 s | 0.71 s, and 2.5 s from all 255 |
| 65,520 bytes | 255 of 255 | 4.7 s | 2.6 s |

- The slow rows need a very large secret and very many shares together. To share something big, encrypt it and split the key.
- A `combine` that is refused because the shares do not make a valid secret has done the same work as one that succeeds, up to the decision. A `newShare` that is accepted then makes the check of the new share and writes it, which one that is refused does not.
- A service that combines shares from people it does not trust should set its own limits on the number and the length of the shares, and should not call `combine` where a slow call does harm.

## Old shares: the legacy entry point

`secrets.js-grempe/legacy` has six functions of 2.x: `share`, `combine`, `newShare`, `extractShareComponents`, `str2hex` and `hex2str`. They read the shares that 1.x and 2.x made, and make shares that 1.x and 2.x read. It exports the six functions only: the `SecretsError` class comes from the main entry point.

```ts
import { combine, hex2str, newShare, share, str2hex } from "secrets.js-grempe/legacy"

// Two of the three shares that version 2.1.0 made of the text "hi".
const first = "80132afcfe38ac93429cf046bb3f0373b94"
const third = "80356ec4c3883465c7b4c0cbdca0d8b4d71"
console.log(hex2str(combine([first, third])))
// => hi

// A fourth share for that set.
const fourth = newShare(4, [first, third])
console.log(fourth)
// => 804c8861bab1203d0a41b10b1f3e70cecbf
console.log(hex2str(combine([fourth, third])))
// => hi

// New shares in the old format: any 3 of these 5 give the secret back.
const shares = share(str2hex("hi"), 5, 3, { bits: 8, padLength: 128 })
console.log(hex2str(combine(shares.slice(2))))
// => hi
```

| Function | What it does |
|---|---|
| `share(secretHex, numShares, threshold, options)` | Splits a secret, given as hex text, into shares of the old format. `numShares` is from 2 to 255 at 8 bits, and up to 1,048,575 at 20 bits. `threshold` is from 2 to `numShares`. The options: `bits`, the size of the field, from 3 to 20 and by default 8, and `padLength`, in bits, from 1 to 1024 and by default 128. As in 2.x, `0`, `null`, `false`, `""` or `NaN` for either means the default, as `undefined` does |
| `combine(shares)` | Returns the secret as hex text. An empty list gives an empty string, as in 2.x |
| `newShare(id, shares)` | Makes the share with the given id from shares of a set. The id is a number, or a string that holds one in hex |
| `extractShareComponents(share)` | Returns the `bits`, the `id` and the `data` of one share |
| `str2hex(str, bytesPerChar)` and `hex2str(hex, bytesPerChar)` | Convert between a string and hex text, as 2.x does. `bytesPerChar` is from 1 to 6, and by default 2 |

What differs from 2.x:

- `bits` and `padLength` are options of `share`, with the defaults shown. There is no `init()`, `getConfig()`, `setRNG()` or `random()`.
- Every error the library throws is a `SecretsError` with a `code`, and the messages are not those of 2.x. An error that is not the library's passes through as it is: one that an object of yours throws when the library reads it, one that `crypto.getRandomValues()` itself throws in `share`, and the engine's own for a result too long to hold.
- The list of shares must be an array, and the id given to `newShare` a number or a string. 2.x converted some other values.
- A list of more than 1,048,575 entries is refused with `ERR_ARGUMENT`. That is the most shares the largest field has, so a longer list could only hold shares it holds already.
- `combine` takes the list of shares and nothing else. In 2.x it had a second parameter, which its documentation did not mention and its `newShare` used.
- `share` tests the random source in every call, where 2.x tested it in `init()`: it draws 16 bytes for nothing else, and throws if all are zero. As in 2.x it also throws once its coefficients hold 128 zero bits in a row, but it counts them within one call, where 2.x counted from one call to the next.

For the same arguments, and for `share` the same random bytes for its coefficients as 2.1.0 draws under Node, each function otherwise returns what 2.1.0 returns and throws where 2.1.0 throws. In a browser 2.1.0 draws four bytes for each coefficient, which this does not follow. The tests compare it with the published 2.1.0 and 1.2.0 at every `bits` setting from 3 to 20.

The old share format has no check. Too few shares, a share of another secret or a changed share can give a wrong secret and no error.

## The single-file builds

`npm run build` also writes each entry point as one minified file with no imports: `dist/secrets.min.js` for the main entry point and `dist/legacy.min.js` for the legacy one. They are ES modules, for a page that loads the library without a bundler. The package holds them, but its entry points do not name them, so they cannot be imported by the name of the package. Load each by its own address or file path.

Each of the two files has its own copy of everything, the `SecretsError` class too, and `legacy.min.js` does not export its copy. So with these files:

- An error that `legacy.min.js` throws is not an instance of the `SecretsError` that `secrets.min.js` exports, and `instanceof` gives `false` for it.
- Tell an error of the library by its `name`, which is `SecretsError`, and its `code`. That works for both files.

With the package itself, and with an application built by a bundler, both entry points share one class, and `instanceof` works for the errors of both. The checks run one small application on the source, on the package, on the builds of four bundlers and on the two single files, and compare what it prints.

## Version 3.0 and this branch

Version 3.0 is a rewrite in TypeScript with a new share format. It is a breaking change: see [Moving from 2.x to 3.0](docs/migrating-from-2.x.md). The design is in [docs/specification.md](docs/specification.md).

On this branch now:

- The specification, and the 372 test vectors that any implementation of the format must pass, in [test/fixtures](test/fixtures).
- The main entry point and the legacy entry point, as this page describes them.
- This page, the guide for moving from 2.x, and the [security policy](SECURITY.md).
- The project's tools: the build, the tests and the checks below.

Nothing is published to npm from this branch. After 3.0.0 is released, 2.x gets security fixes for 12 months and 1.x gets none. Until then, 2.x is the supported release, and 1.x is deprecated and gets fixes for serious security problems only.

## Working on this branch

```bash
mise install
npm ci
npm run check
```

[mise](https://mise.jdx.dev) installs the versions of Node.js, Deno, Bun and the workflow linters that [.tool-versions](.tool-versions) pins. It is optional. Without it you need Node.js 22.19 or later, and `npm run check` reports whatever else it cannot find as skipped.

`npm run check` runs everything that can run on your machine. The parts can be run on their own:

| Command | What it does |
|---|---|
| `npm test` | The tests on Node.js, which fail below 100% coverage of `src/` |
| `npm run test:browser` | The tests in Chromium, Firefox and WebKit. Install them first with `npx playwright install`. On Linux that is `npx playwright install --with-deps` |
| `npm run test:workers` | The tests in the Cloudflare Workers runtime |
| `npm run test:mutation` | Mutation tests |
| `npm run lint` | Lint and format check. `npm run format` fixes what it can |
| `npm run typecheck` | Type check |
| `npm run build` | Build the package into `dist/` |
| `npm run check:package` | Check the contents and types of the package that would be published. Run `npm run build` first |
| `npm run check:bundlers` | Build and run a small application with webpack, Vite, esbuild and Rollup. Run `npm run build` first |
| `npm run benchmark` | Time `split` and `combine` at the sizes of the table in section 7.1 of the specification |
| `npm run timing` | Check that `combine` takes the same time whatever the threshold of the shares is, and whatever is wrong with them. It needs a machine that is doing nothing else, and is not part of `npm run check` |
| `npm run build:hermes` | Build Hermes, the engine React Native uses, from source. `npm run check` then also runs on it. Needs git, CMake and a C++ compiler |

[package.json](package.json) lists the rest. GitHub Actions runs the checks on Node.js 22, 24 and 26, the three browsers, the Workers runtime, Deno and Bun. The check on Hermes runs only on your machine.

## Security

Please report security problems privately, as the [security policy](SECURITY.md) describes. Do not open a public issue for them.

## Credits and license

secrets.js was written by Alexander Stetsyuk. This is a fork of [the original](https://github.com/amper5and/secrets.js), maintained by Glenn Rempe.

Released under the MIT License. See [LICENSE](LICENSE).
