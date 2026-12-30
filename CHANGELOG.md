# Changelog

Changes to `secrets.js-grempe`, newest first within each release line. Dates are when the version was published on npm (UTC).

Versions 1.x and 2.x share one API and one share format. Version 3.0 is a rewrite with a new share format.

The entries of released versions are kept as they were written. Where one speaks of the README or of files in the repository, it means those of that version.

## 3.0.0, in development

Not released. It is being built on the `next` branch. That branch makes and combines shares in the new format, and reads and writes the shares of 1.x and 2.x.

### Done on the branch so far

- Added the specification of version 3.0, [docs/specification.md](docs/specification.md): the new share format, the API, what is and is not protected, and the tools the project uses.
- Added the 372 test vectors that an implementation of the new format must pass, in `test/fixtures`.
- [Breaking] Removed the 2.x library: `secrets.js`, `secrets.min.js`, the type declarations `secrets.js.d.ts`, the Jasmine specs, the examples and the benchmark.
- [Breaking] The package is now an ES module written in TypeScript, for Node.js 22.12 or later, with two entry points: `secrets.js-grempe` and `secrets.js-grempe/legacy`.
- A new test suite, on Vitest, with 100% coverage of `src/` required. It runs on Node.js 22, 24 and 26, in Chromium, Firefox and WebKit, and in the Cloudflare Workers runtime.
- A smaller script runs on Deno and Bun in CI, and on Hermes on a developer's machine after `npm run build:hermes`. It runs the test vectors, and checks the arithmetic and the legacy entry point.
- Mutation tests, checks of the package that would be published, and builds with four bundlers.
- The versions of the command-line tools are pinned in `.tool-versions`, for [mise](https://mise.jdx.dev).
- The README is rewritten for this branch. A test type checks and runs its TypeScript and JavaScript samples, and checks that each command it shows exists in the project.
- The changelog moved from the README to this file.
- Added the `secrets.js-grempe/legacy` entry point, which reads and writes the shares of 1.x and 2.x, with `share`, `combine`, `newShare`, `extractShareComponents`, `str2hex` and `hex2str`. For the same arguments, and for `share` the same random bytes for its coefficients as 2.1.0 draws under Node, each returns what 2.1.0 returns and throws where 2.1.0 throws. Tests compare it with the published 2.1.0 and 1.2.0 at every `bits` setting from 3 to 20.
- [Breaking] In the legacy entry point `bits` and `padLength` are options of `share()`, and every error of the library's own is a `SecretsError`, with a message that is not the one 2.x gave. An error that is not the library's passes through: one that an object of the caller's throws when it is read, one that `crypto.getRandomValues()` itself throws, and the engine's own for a result too long to hold. A list of shares that is not an array, and a `newShare()` id that is neither a number nor a string, are refused where 2.x converted some of them.
- [Breaking] In the legacy entry point `share()` tests the random source in every call, on 16 bytes that it uses for nothing else, where 2.x tested it in `init()`. It throws once its coefficients hold 128 zero bits in a row, as 2.x does, but counts them within one call, where 2.x counted from one call to the next.
- Amended the specification on 2026-12-30: `split` refuses a random source whose first 11 bytes are all zero, `ERR_NO_RANDOM` covers that case, and the legacy entry point matches 2.1.0 for arguments of the declared types. Five test vectors were added for the first of these, and the 367 earlier ones are unchanged.
- Added the arithmetic of the new share format, and of the old one, written without branches or table lookups that depend on secret values. It is checked on every platform the tests run on.
- [Breaking] Added the new share format and the API of the main entry point: `split`, `combine`, `newShare`, `inspect`, `normalizeShare`, `shareToBytes`, `bytesToShare`, `hexToBytes` and `bytesToHex`, and the `SecretsError` class of the errors it throws. Three kinds of error are not the library's and pass through as they are: one that an object of the caller's throws when the library reads it, one that `crypto.getRandomValues()` itself throws, and the platform's own for a text or an array too large for it. Secrets are bytes (`Uint8Array`), not hex strings. Shares made in the new format cannot be read by 1.x or 2.x.
- Shares are checked: a share that was mistyped, cut short or changed, shares from different splits, and too few shares give an error instead of a wrong secret.
- [Breaking] `init()`, `getConfig()`, `setRNG()` and `random()` are gone. Random bytes come only from the platform's `crypto.getRandomValues()`. Where it is missing, or the first 11 bytes it gives are all zero, `split` throws.
- The library has its own SHA-256 and HMAC-SHA-256, because the platform's are asynchronous and no function of the library is. They are tested against the examples of FIPS 180-4 and RFC 4231, and against the platform's own.
- All 372 test vectors run in the test suite and in the script for Deno, Bun and Hermes.
- Tests check which operations combining calls and on how much data: they are the same, up to the decision to accept or refuse, whatever the shares contain. Tests count what each comparison reads: every byte, word or character once, wherever the first difference is. Tests check that the library wipes its copies of the secret.
- The library's own lists get their entries by being defined, not with `push()`, so that a getter or a setter planted at an index of `Array.prototype` or `Object.prototype` is never given a share or a working buffer and never answers for one. `split` copies the secret before it reads any option. Both were found by an independent review of the branch, before any release.
- The legacy entry point reads a list of shares as the main one does: its length once, which must be a whole number of at most 1,048,575, and its entries as the list's own, copied before any is examined. A hole in the list is not a share, whatever a prototype holds at that index. 2.1.0 reads an object that stands in for an array and claims a length that is no whole number, where this is refused. Found by a second independent review, before any release.
- The declarations of the main entry point let every option be an explicit `undefined`, as its code always did: `padTo`, `showThreshold` and `labels` of `split`, and `labels` of `newShare`, `normalizeShare` and `bytesToShare`. An application that is checked with `exactOptionalPropertyTypes` was refused before.
- A share of the new format that is given to the legacy entry point is refused as before, with `ERR_SHARE_FORMAT`, and the message now says that the main entry point reads it. It goes by how the text starts: `v3_`, or `03`.
- A test reads the source of the functions that must not branch on a value or use one as an index: the arithmetic on rows and in the field, the hex digits, the comparison of bytes, SHA-256, and the decision of `combine`. It refuses `if`, conditional expressions, `&&`, `||`, comparisons, `while`, `break`, `continue`, a return that is not the last statement, a call that is not on the function's list, and an index made of anything but loop counters, numbers and positions. Three exceptions are listed, each with its reason. A multiplication skipped for a word that is zero, which no test of results or of reads can see, now fails this test.
- `npm run timing` times combining against the threshold of the shares and against what is wrong with them, for use before a release. `npm run benchmark` times `split` and `combine` at the sizes of the table in section 7.1 of the specification.
- The README is the full documentation of 3.0: what the format protects and what it does not, each function with its arguments, defaults, limits and errors, the two text forms of a share, what may change when a share is copied, splitting a share again, the error codes, the platforms, and the time large calls take.
- Added [docs/migrating-from-2.x.md](docs/migrating-from-2.x.md), the guide for moving from 2.x: which call becomes which, what has no equivalent, how to keep using old shares, how to move a secret from old shares to new ones, and what CommonJS code has to do.
- `SECURITY.md` says which versions are supported before and after 3.0.0, and what the new format protects and what it does not.
- The test of the documentation now covers the README, the guide and `SECURITY.md`. Besides the samples and the commands, it checks that a function named with its parameters has those parameters in the code, in this version or in the published 2.1.0, that every link to a file or a heading of the repository leads somewhere, and it runs CommonJS samples.
- The package check and the bundler checks use both entry points, not only load them, and the package check runs the two single-file builds.

## 2.x

### 2.1.0 (2026-12-29)

- The library now loads when bundled with webpack, Vite and other tools (see [Bundlers](https://github.com/grempe/secrets.js/tree/v2.1.0#bundlers)), and under AMD loaders such as RequireJS. In those environments version 2.0.x threw `Initialization failed.` when it was loaded, because the module wrapper handed it no `crypto` object. It now falls back to the `crypto` object of the global scope. Environments where 2.0.x already worked are not affected: a working `crypto` module from `require()` is still preferred. See [issue 20](https://github.com/grempe/secrets.js/issues/20).
- A failed `secrets.init()`, for example `secrets.init(2)`, used to leave the library unconfigured. A later `secrets.combine()` could then return a wrong secret without an error, and `secrets.share()` threw `config.rng is not a function`. The previous configuration is now kept when `init()` throws.
- [Behavior change] `secrets.combine()` throws `Mismatched shares: Different lengths.` when the lengths of the shares show that they cannot all belong to one secret. Previously such shares were combined anyway and gave a wrong result without an error. At the default 8 bits, and at every other setting that is a multiple of 4, all shares must have exactly the same length, so a share that was cut off when it was copied is always caught. At the other settings `secrets.newShare()` can add zeros at the front of a share. There a share may be longer than the shortest one if its extra digits are all zeros, and a cut-off share is caught often but not reliably. At some of those settings a cut-off share that came from `secrets.newShare()` is never caught. Every share the library has ever made is still accepted. A share whose leading zeros were removed by hand is refused, because it cannot be told apart from one that was cut off.
- [Behavior change] `secrets.combine()` throws `Mismatched shares: Different data for the same id.` when two shares have the same id but different data. Previously it used whichever of the two came first, so the result depended on the order of the shares. The same share given more than once is still accepted, in upper or lower case. This also applies to shares from two separate `secrets.share()` calls on the same secret. Such shares cannot be combined with each other. Giving both sets used to return the secret only when the shares of one set came first and the other set added no new ids, and returned a wrong result otherwise. It now throws as soon as two of them have the same id.
- A share that is not a string now gives `Invalid share : Share must be a string.` instead of a `TypeError`. `secrets.newShare()` with a missing id gives its documented error instead of a `TypeError`.
- Type declarations: the arguments of `init()` are optional, `setRNG()` accepts a function and returns a boolean, and `newShare()` accepts a string id.
- The npm package now contains only `secrets.js`, `secrets.min.js`, the type declarations, `README.md`, `LICENSE` and `SECURITY.md`. The tests, examples and audit report are no longer installed. They remain in the repository.
- `secrets.min.js` is built by `npm run build` with a pinned minifier and can be reproduced byte for byte. Its banner carries the version instead of the build date.
- [Testing] Replaced Grunt with npm scripts, updated Jasmine, and added continuous integration on current Node.js releases, headless Chrome and older Node.js versions.
- [Testing] The specs no longer depend on the order they run in.
- Removed the `npm run watch` task.

### 2.0.1 (2026-12-29)

- [Security] The Node.js random number generator assumed `crypto.randomBytes()` returns a `Buffer`. If it returned a plain `Uint8Array` (a `crypto` shim, a bundler substitution or an alternative runtime) the bytes were mis-encoded, giving biased coefficients and, for `bits` larger than 8, shares that contained parts of the secret. Bytes are now encoded explicitly and anything that is not the requested number of bytes is rejected. See [issue 108](https://github.com/grempe/secrets.js/issues/108).
- [Security] Every random coefficient is validated before use. The library throws `Random number generator returned invalid data.` instead of continuing with output that is not a string of exactly `bits` binary digits.
- [Security] Polynomial coefficients are now drawn uniformly from the whole field, including zero. The built-in generators used to discard an all zero draw and draw again, so no coefficient was ever zero. That made fewer than the threshold number of shares reveal a little about the secret: each share ruled out one possible value of each `bits`-sized part of it. A single split leaked a negligible amount. Splitting the same secret many times leaked more each time, and at the default 8 bits one share from each of about 2000 splits was enough to recover the secret (about 35 splits at 3 bits). Shares created by earlier versions are not made weaker or stronger by upgrading. See [issue 107](https://github.com/grempe/secrets.js/issues/107).
- As a result, part of a share can now equal the matching part of the secret, about once in 256 at 8 bits for a threshold of 2. This is expected and reveals nothing, because a share that could never equal the secret is what leaked information before.
- [Security] A random source that only returns zeros is rejected when the library loads, instead of looping forever. If a source starts returning only zeros later, `share()` and `random()` throw once 128 zero bits have been drawn in a row. With the default padding that is before `share()` returns anything.
- `secrets.random()` throws if the RNG returns anything other than binary digits.
- The `setRNG()` self-test requires strictly binary output, no longer rejects a uniform RNG that happens to return zero, and rejects an RNG that only returns zeros.
- [Behavior change] In an environment where the random source does not return bytes, the library now throws when it is loaded. Previously it loaded and produced weak shares. Because this happens at load, `setRNG()` cannot be used to recover there.
- [Behavior change] A custom RNG that returns fewer than `bits` characters now makes `share()` throw.
- The share format is unchanged. Shares interoperate with 1.x and 2.0.0.

### 2.0.0 (2019-09-08)

- [BREAKING] Removed SJCL random number generator. Modern browsers have all the support they need for `crypto.getRandomValues()`.
- Modernize build and test process
- Lint and Prettier JS and Markdown files
- Implement `npm run ...` scripts for common tests and build tasks
- Remove global dev dependencies
- Remove references to, and use of, Bower installation

## 1.x

### 1.2.0 (2026-12-29)

- The library now loads where there is no `window` object, such as a web worker, a service worker or a server runtime without Node's `crypto` module, when it is loaded with `importScripts()` or through a bundler. Earlier versions threw `ReferenceError: window is not defined` there while loading. The library now looks for `crypto.getRandomValues()` on `window` first, as before, and then on `self`, `globalThis` and `global`. Environments where 1.1.1 loaded choose the same generator as before.
- A failed `secrets.init()`, for example `secrets.init(2)`, used to leave the library unconfigured. A later `secrets.combine()` could then return a wrong secret without an error, and `secrets.share()` threw `config.rng is not a function`. The previous configuration is now kept when `init()` throws.
- [Behavior change] `secrets.combine()` throws `Mismatched shares: Different lengths.` when the lengths of the shares show that they cannot all belong to one secret. Previously such shares were combined anyway and gave a wrong result without an error. At the default 8 bits, and at every other setting that is a multiple of 4, all shares must have exactly the same length, so a share that was cut off when it was copied is always caught. At the other settings `secrets.newShare()` can add zeros at the front of a share. There a share may be longer than the shortest one if its extra digits are all zeros, and a cut-off share is caught often but not reliably. At some of those settings a cut-off share that came from `secrets.newShare()` is never caught. Every share the library has ever made is still accepted. A share whose leading zeros were removed by hand is refused, because it cannot be told apart from one that was cut off.
- [Behavior change] `secrets.combine()` throws `Mismatched shares: Different data for the same id.` when two shares have the same id but different data. Previously it used whichever of the two came first, so the result depended on the order of the shares. The same share given more than once is still accepted, in upper or lower case. This also applies to shares from two separate `secrets.share()` calls on the same secret. Such shares cannot be combined with each other. Giving both sets used to return the secret only when the shares of one set came first and the other set added no new ids, and returned a wrong result otherwise. It now throws as soon as two of them have the same id.
- [Bug fix] `secrets.newShare()` wrote the wrong id on the share when the id was 10 or more. The decimal digits of the id were read as hex, so the share for id 10 was labelled 16 (`10` in hex). A share labelled that way combines to a wrong secret without an error. At the default 8 bits this affected ids 10 to 99; ids of 100 and above were refused with an error. Ids 1 to 9 were never affected, and nor were the shares that `secrets.share()` makes. Versions 2.0.0 and later never had this problem.
- If you hold a share that `secrets.newShare()` made with version 1.1.1 or earlier and an id of 10 or more, it can be repaired. Read the id digits, which follow the first character of the share, as a decimal number and write that number back in hex with the same number of digits. For example a share made with id 10 starts with `810`, and becomes `80a` followed by the same data.
- A share that is not a string now gives `Invalid share : Share must be a string.` instead of a `TypeError`.
- [Behavior change] `secrets.setRNG("browserCryptoGetRandomValues")` now works wherever the global scope has `crypto.getRandomValues()`, including current Node.js. Previously it threw a `ReferenceError` outside a browser page.
- The npm package now contains only `secrets.js`, `secrets.min.js`, the README, the license and the security policy. It no longer ships the specs, examples and build files.
- Development: Grunt is replaced by npm scripts, the specs run on a current Jasmine, and the suite runs in GitHub Actions on Node.js and in headless Chrome. `secrets.min.js` is built reproducibly and carries the version in its header.
- The share format and the shares produced are unchanged. Shares interoperate with every 1.x and 2.x version.

### 1.1.1 (2026-12-29)

- [Security] The Node.js random number generator assumed `crypto.randomBytes()` returns a `Buffer`. If it returned a plain `Uint8Array` (a `crypto` shim, a bundler substitution or an alternative runtime) the bytes were mis-encoded, giving biased coefficients and, for `bits` larger than 8, shares that contained parts of the secret. Bytes are now encoded explicitly and anything that is not the requested number of bytes is rejected. See https://github.com/grempe/secrets.js/issues/108
- The SJCL fallback returned no value when its output was all zeros, and the rest of the library then happened to treat that as a zero coefficient. It now returns the zero explicitly, so the result no longer depends on how an invalid number is handled.
- [Security] Every random coefficient is validated before use. The library throws `Random number generator returned invalid data.` instead of continuing with output that is not a string of exactly `bits` binary digits.
- [Security] Polynomial coefficients are now drawn uniformly from the whole field, including zero. The built-in generators used to discard an all zero draw and draw again, so no coefficient was ever zero. That made fewer than the threshold number of shares reveal a little about the secret: each share ruled out one possible value of each `bits`-sized part of it. A single split leaked a negligible amount. Splitting the same secret many times leaked more each time, and at the default 8 bits one share from each of about 2000 splits was enough to recover the secret (about 35 splits at 3 bits). Shares created by earlier versions are not made weaker or stronger by upgrading. See [issue 107](https://github.com/grempe/secrets.js/issues/107).
- As a result, part of a share can now equal the matching part of the secret, about once in 256 at 8 bits for a threshold of 2. This is expected and reveals nothing, because a share that could never equal the secret is what leaked information before.
- [Security] A random source that only returns zeros is rejected when the library loads, instead of looping forever. If a source starts returning only zeros later, `share()` and `random()` throw once 128 zero bits have been drawn in a row. With the default padding that is before `share()` returns anything.
- The `setRNG()` self-test requires strictly binary output, no longer rejects a uniform RNG that happens to return zero, and rejects an RNG that only returns zeros.
- [Behavior change] In an environment where the random source does not return bytes, the library now throws when it is loaded. Previously it loaded and produced weak shares.
- [Behavior change] A custom RNG that returns fewer than `bits` characters now makes `share()` throw.
- The share format is unchanged. Shares interoperate with 1.1.0 and 2.0.0.

### Never released: `secrets.seedRNG()`

- A `secrets.seedRNG()` function, which seeded the SJCL generator, was added to the development branch in March 2015 under the version number 1.2.0. Its entry read: "Added `secrets.seedRNG()` function to allow seeding the SJCL RNG instantly via Browser or Node.js RNG's or with entropy from an external server." That version was never published. The function was removed with SJCL before 2.0.0, and it is not in the 1.2.0 that was published in 2026.

### 1.1.0 (2015-03-01)

- Added `grunt watch` task to auto-run tests and minification on every JavaScript file save.
- Minified file now contains name, version and author comments automatically.
- Configured basic `grunt` tasks for minification, Node.js testing with Jasmine, jshint, eslint. Removed Karma test runner and manual minification and testing steps. Just run `grunt`.
- [Bugfix] calling `secrets.init()` now actually resets *all* internal state back to the default settings. Previously `init()` only reset some internal values. `init()` now calls a new private function `reset()` to accomplish this.
- [Enhancement] If the [Stanford Javascript Crypto Libarary (SJCL)](https://bitwiseshiftleft.github.io/sjcl/) is loaded in the browser it can be used as a fallback, or explicitly selected, CSPRNG for those browsers that don't support `crypto.getRandomValues()`. It uses the Fortuna RNG and collects additional entropy from mouse movements continually. The downside is that it requires mouse movements initially before `secrets.random()` can be called.  `secrets.random()` will throw an Error if called when SJCL is not fully seeded. Currently set to use the maximum SJCL 'paranoia' level of 10. An enhancement to this might be to call out to retrieve one or more external sources of entropy (and mixing them together) to pre-seed the RNG when the library is loaded.
- [Enhancement] You can now pass a string to `init()` or `setRNG()` which forces loading of a specific RNG (whether it will work or not in your current env!)
- Re-factored how `getRNG()` works internally. Now it returns small focused functions, not a giant function with detection conditionals. If SJCL is loaded the RNG tests are skipped since they would always initially fail due to the entropy pool being initally empty. This should be OK for this 'trusted' RNG.

### 1.0.0 (2015-02-26)

- Packaging cleanup and ready for 1.0.0 release on Bower and NPM.
- [Enhancement] Now supports the Javascript Universal Module Definition [UMDJS](https://github.com/umdjs/umd) for loading this module in the Browser with a `secrets` global, using an AMD Module loader like require.js, or in Node.js apps.
- Refactor getRNG() to no longer have embedded `require` now that crypto is included on module load with the UMDJS change.
- Updated README.md with info about this fork of secrets.js.
- Added some simple examples of usage to the examples folder.

## 0.x

Version 0.2.0 was the first version of this fork. It was tagged on 2015-02-19 and was never published on npm. Versions 0.1.x are versions of [the original secrets.js](https://github.com/amper5and/secrets.js) by Alexander Stetsyuk, and their dates are not recorded here.

### 0.2.0

- [Enhancement] Extend the output of getConfig() to include the `radix` and `maxShares` properties.
- [Security] Zero-pad all secrets in multiples of 128 bits (instead of 0) by default.
- [Performance] Massive (100x) speed optimization to padLeft() private function (the second most frequently called block of code internally).
- [Testing] Added a full jasmine test suite and Karma test runner. Karma runs will also generate code coverage HTML reports. Code coverage is currently >90%.
- [Testing] Expose all private functions as Underscore (_) prefixed functions to allow direct unit testing.
- [Security] Removed Math.random fallback random number generator. Should always fail safe, even if it means not working. `secrets.getConfig().unsafePRNG` will always result in undefined now as it is no longer ever set.
- Refactored away need to know anything about `global` var.
- [Testing] jslint.com, jshint.com, and eslint CLI warnings for code and style now clean.
- Beautify code.

### 0.1.8

- bugfix release

### 0.1.7

- added config.unsafePRNG reset when supplying a new PRNG

### 0.1.6

- Removed JSBN dependency, support for arbitrary radices, and the `convertBase()` function, with attendant 50% file size reduction.
- Fixed bug where leading zeros were dropped.
- Renamed string conversion functions.

### 0.1.5

- getConfig() returns information about PRNG

### 0.1.4

- new share format
