# Security Policy

## Supported versions

| Version | Status |
| --- | --- |
| 2.0.1 and later 2.x releases | Supported. This is the current release line. |
| 1.1.1 and later 1.x releases | Deprecated. Fixes for serious security problems only. Please upgrade to 2.x. |
| 2.0.0, 1.1.0, 1.0.0 | Not supported. Please upgrade. |

The 1.x and 2.x lines keep their interface and share format. Shares created by any released version can be combined by any other. There is one exception: in 1.x up to 1.1.1, `secrets.newShare()` wrote the wrong id on the share when the id was 10 or more. Such a share has to be repaired before any version can use it, and the 1.2.0 changelog in the README of the `1.x` branch explains how.

## Reporting a vulnerability

Please report security problems privately. Do not open a public issue or pull request for them.

Use GitHub's private vulnerability reporting for this repository:

https://github.com/grempe/secrets.js/security/advisories/new

It helps to include:

- the version of `secrets.js-grempe` you are using
- where it runs: Node.js version, browser, bundler, React Native or another runtime
- where `crypto` comes from in that environment, if it is a shim or polyfill
- the smallest example that shows the problem
- what an attacker could learn or change

This project is maintained on a best-effort basis. You will get a reply as soon as the maintainer is able to look at the report. Fixes are released for the supported versions above, and reporters are credited in the advisory unless they ask not to be.

Published advisories are listed at https://github.com/grempe/secrets.js/security/advisories

## Known limitations

These are properties of the design in the 1.x and 2.x lines. They are documented here so that they are not a surprise, and they are not treated as vulnerabilities.

- **Shares are not authenticated.** A share that has been altered, or swapped for a share from another secret, generally combines to a wrong result without an error. From versions 2.1.0 and 1.2.0 `combine()` throws in the two cases it can recognise: shares whose lengths show that they cannot all belong to one secret, and two shares with the same id but different data. The first catches a truncated share: always at the default 8 bits and the other settings that are a multiple of 4, and often but not reliably at the rest. Shares from two separate `share()` calls on the same secret cannot be mixed, and the second check refuses them when two have the same id. If you need to detect the rest, store a hash or MAC of the secret, or of each share, alongside the shares.
- **Share length reveals secret length.** Secrets are zero-padded to a multiple of 128 bits by default, so the length is only revealed to that granularity.
- **Fewer shares than the threshold give no error.** `combine()` cannot know the threshold and returns a wrong result.
- **Not constant time.** The field arithmetic uses lookup tables and data-dependent branches, and secrets are held in JavaScript strings that cannot be wiped from memory.
- **`testRandom` is not random.** The `"testRandom"` generator exists for the test suite. Never select it in an application.
- **Custom random number generators are your responsibility.** `setRNG()` checks the format of the output, not its quality.
