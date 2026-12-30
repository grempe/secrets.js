# secrets.js-grempe 3.0: specification

Draft 4, 2026-12-29. Milestone M0 of `2026-12-29-v3-plan.md`. **Approved by the maintainer on 2026-12-29.** Later changes to the format or the API are changes to an approved specification: they need the maintainer's agreement and an entry in section 11.

This document fixes four things: the new share format, the API, what the library does and does not protect against, and the tools the project is built and tested with. Sections 2 to 5 are the format and are written so that someone could implement it in another language from this text alone. Words like "must" in those sections are requirements.

A throwaway prototype of this draft produced the test vectors (`vectors.json` and `vectors-large.json`, in `test/fixtures`). The prototype was there to prove the format works. It is not the start of the library.

Paths in this document that begin with `tmp/` are the maintainer's working files from the design stage: the prototype, the benchmarks and the reviewers' scripts. They are not in the repository.

## What changed since draft 3

Two independent reviews were run on draft 3, a third checked the fixes, and a fourth reviewed the constant-work change. None found a way to recover a secret or forge a share. They found claims worded too strongly, sentences with two readings, and gaps in the test vectors. Section 11 records them.

| Change | Why |
|---|---|
| **Combining does the same work whatever the threshold, the secret or the outcome** (section 4.3) | Review F measured that the hidden threshold showed in how long a recovery took: a spread of 56% in one test, now 0.5%. You said speed is not the concern, and for ordinary use it costs nothing. A further measure, blinding, was tried and dropped on your decision (section 8) |
| Section 7 says plainly what someone with two or more shares can do and learn | Reviews F and G |
| 43 characters are ignored when reading, up from 30: soft hyphens and the text-direction marks are added (section 2.2) | Software inserts them into pasted text, and a person cannot see them |
| Only ASCII letters and digits count in a share. The text limit is counted in Unicode code points | In other languages, case-insensitive matching accepted `ſ` for `s` and Arabic-Indic digits for share numbers |
| The main entry no longer parses old shares at all: `inspect()` and `normalizeShare()` report them as `ERR_LEGACY_SHARE` | The rules for doing so were unspecified, and the prototype disagreed with the text |
| Converting hex to bytes follows the no-branch rule | Share bytes are as sensitive as the payload |
| Hardening against hostile callers in the same program (section 6.1) | Review F: a planted `Object.prototype.showThreshold`, a list that changes length, a 512 MiB array |
| 367 test vectors, up from 185 | Review E built 337 wrong implementations; 109 passed the draft 3 vectors |
| About 30 sentences reworded | Reviews E, F and G |

## What changed since draft 2

Two independent reviews were run on draft 2, and you asked for several things.

| Change | Why |
|---|---|
| **The threshold is hidden by default.** It moves inside the split payload. `showThreshold: true` puts it in the open (section 2.1) | You asked. In draft 2 it was the second byte of every share |
| **The tag is keyed.** 7 random bytes are split along with the secret and key a 7-byte HMAC tag (section 2.3) | Review D confirmed that with draft 2's tag, a holder who knew the secret could swap in another one, a holder could test guesses of the secret, and an automated combining service could be forced to accept a forgery after about a day of attempts. All three now fail |
| **A readable labelled form**, written by default: `v3_set57108747_share1_…_end`. Bare hex is still accepted, and `labels: false` writes it (section 2.2) | You asked. The labels are the share's own header fields, so the check covers them |
| **Whitespace and invisible characters are ignored** when reading a share; anything else unexpected is refused (section 2.2) | You asked |
| Combining interpolates through every share given, then verifies (section 4) | Needed for a hidden threshold. It also means nothing is examined before the tag is verified |
| Many more test vectors (section 5) | Review C built 112 wrong implementations; 36 passed the draft 2 vectors |
| Payload limit of 65,536 bytes is settled | You agreed |
| Smaller fixes from both reviews: argument types, holes in lists, faked array lengths, wording | Section 11 |

A share of a 16-byte secret is now 98 characters with labels and 86 as bare hex. In draft 2 it was 86, and in 2.x it is 67.

## 1. Decisions this builds on

Accepted on 2026-12-29:

| | Decision |
|---|---|
| D1 | New share format by default. Old shares are read and written through a separate `legacy` entry point |
| D2 | ES module only. Node 22.12 or later |
| D3 | The package keeps the name `secrets.js-grempe` |
| D4 | No custom random source. Only `crypto.getRandomValues()` |
| D5 | The new format uses GF(2^8) only |
| D6 | Synchronous API with a built-in SHA-256 |
| D7 | 2.x gets security fixes for 12 months after 3.0.0. 1.x ends at 3.0.0 |

Branches, as agreed: 3.0 is built on a `next` branch, `main` stays 2.x until release day, and a `2.x` branch is cut from `main` on that day.

### 1.1 Quality goals

- **100% test coverage of the shipped code.** Every line, branch, function and statement in `src/` is run by a test, and CI fails below 100%. There are no coverage exclusions: code that no test can reach is removed, not marked as ignored.
- **Coverage is not the proof.** Mutation tests (section 9) change the code and check that a test fails, which is what shows the tests would notice a bug.
- **The aim is a test vector for every rule in sections 2 to 4 that can be seen from outside**, and every vector runs on every platform in section 9. Each review so far has found rules without one, so mutation tests keep checking this. The rules that cannot be seen from outside (section 5) get instrumented tests.

## 2. Share format, version 3

### 2.1 The bytes of a share

A secret is a sequence of 1 or more bytes. Splitting it gives `n` shares, any `t` of which recover it (`2 ≤ t ≤ n ≤ 255`). `t` is the threshold.

| Offset | Length | Field | Value |
|---|---|---|---|
| 0 | 1 | version | `0x03` |
| 1 | 1 | shown threshold | `0x00` if the threshold is not shown; otherwise `t`, 2 to 255. `0x01` is invalid |
| 2 | 1 | id | the share's number and x-coordinate, 1 to 255 |
| 3 | 4 | set id | random, the same in every share of one split |
| 7 | L | data | this share's value for each payload byte |
| 7 + L | 4 | check | truncated hash of the first 7 + L bytes |

`L` is the payload length (section 2.3). **`L` is at least 17 and at most 65,536.** A share is therefore 28 to 65,547 bytes.

Every share of one split has the same shown-threshold byte: all zero, or all `t`.

### 2.2 Text forms

A share's bytes are written as text in one of two forms. A reader must accept both. In both forms each ASCII letter may be in either case.

**Only ASCII counts.** The letters of the form are `A` to `Z` and `a` to `z`, and its digits are `0` to `9`. No other character stands for one of them, whatever its upper-case or lower-case form is. U+017F (`ſ`) is not `s`, U+212A (the Kelvin sign) is not `k`, and digits from other scripts are not digits. An implementation that uses case-insensitive matching must make sure it is ASCII-only.

**Bare form.** Two hex digits for each byte, 56 to 131,094 digits. It always starts with `03`.

**Labelled form.** The header fields are written out so a person can read them:

```
v3_set<set id>_share<id>_<data and check>_end                  threshold not shown
v3_set<set id>_share<id>_need<threshold>_<data and check>_end  threshold shown
```

- `<set id>` is exactly 8 hex digits.
- `<id>` and `<threshold>` are decimal, written with the ASCII digits `0` to `9`, with no leading zero and no sign. `<id>` is 1 to 255. `<threshold>` is 2 to 255.
- `<data and check>` is the hex of the last `L + 4` bytes of the share: 42 to 131,080 digits, an even number.
- The `need` part is present exactly when the shown-threshold byte is not zero.
- The parts are joined by single underscores, in this order, with nothing else.

The two forms carry the same bytes. The check (section 2.4) is computed over the bytes, so it covers the labels: changing `share1` to `share7` is caught exactly as changing a hex digit is.

Example, the same share in both forms:

```
03000157108747c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9
v3_set57108747_share1_c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9_end
```

**Hex digits.** "Hex digit" means one of these 22 ASCII characters and no other: `0` to `9`, `a` to `f`, `A` to `F`.

**Ignored characters.** Before anything else is looked at, a reader removes every occurrence of these 43 characters, wherever they are, including inside a keyword or between the two digits of a byte:

- The 25 characters with the Unicode `White_Space` property: U+0009 to U+000D, U+0020, U+0085, U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F, U+3000.
- The 12 with the `Bidi_Control` property, which mark text direction: U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069.
- The 2 with the `Join_Control` property: U+200C, U+200D.
- Four more invisible characters: U+00AD (soft hyphen), U+200B (zero-width space), U+2060 (word joiner), U+FEFF (byte order mark).

The list is fixed. It does not grow with later versions of Unicode.

Every other character that is not part of the form is an error. Hyphens, quotation marks, a `0x` prefix and every other invisible character are refused. Which error is given is decided by the order of the checks in section 4, step 1.

**Length of the text.** Text of more than 262,188 characters, counted before anything is removed, is refused. A character is a Unicode code point: one above U+FFFF counts once, and so does an unpaired surrogate. Do not count UTF-16 code units or bytes of UTF-8.

**Writing.** A writer produces lower case, with no ignored characters.

**Old shares.** No share made by 1.x or 2.x can start with `0`, `1`, `2` or `v`, because those start with a base-36 digit from `3` to `k`. Every published 1.x and 2.x version refuses a version 3 share in either form (tested on 1.0.0, 1.1.0, 1.1.1, 1.2.0, 2.0.0, 2.0.1 and 2.1.0). The message they give talks about the number of bits or the share id, which is misleading but harmless.

**Reserved for the future.** A later version's bare form must keep its version byte below `0x30`, so that it starts with `0`, `1` or `2`. A later labelled form must start with `v`, the version in decimal, and an underscore. Any other new text form must start with a character that is not a digit and not a letter from `a` to `k` in either case.

### 2.3 Payload

The payload is what actually gets split:

```
payload = tag (7 bytes) || key (7 bytes) || threshold (1 byte) || secret || 0x80 || zero or more 0x00
```

| Payload offset | Length | Field |
|---|---|---|
| 0 | 7 | tag |
| 7 | 7 | key: random |
| 14 | 1 | threshold `t`, always, whether or not it is shown in the header |
| 15 | 1 or more | secret |
| after the secret | 1 | `0x80` |
| after that | 0 or more | `0x00` |

- **Padding.** After the secret comes one byte `0x80`, then the fewest `0x00` bytes that make the payload length a multiple of `padTo`. `padTo` is a whole number chosen by whoever splits (default 16, allowed 1 to 1024). A reader does not need to know it. If the padded payload would be longer than 65,536 bytes, the split is refused with `ERR_ARGUMENT`. The largest secret is therefore 65,520 bytes, or fewer when `padTo` does not divide 65,536.
- **Tag.** The first 7 bytes of

  ```
  HMAC-SHA-256( key = the 7 key bytes,
                message = label_secret || 0x03 || shown threshold || set id || payload bytes 14 to L − 1 )
  ```

  where `label_secret` is the 20 ASCII bytes `secrets.js/v3/secret`, `0x03` is the version byte, the shown threshold is byte 1 of the share header (`0x00` or `t`), and the set id is its 4 bytes. The last part is everything in the payload after the key: the threshold byte, the secret, the `0x80` and the zeros. HMAC is as defined in RFC 2104, with SHA-256.

The tag, the key and the threshold are split along with the secret. Each payload byte is shared with its own fresh random polynomial, so fewer than `t` shares reveal nothing about any payload byte.

What this gives:

- Someone who knows the secret still cannot compute the tag for a different secret, because they do not know the key.
- The tag covers the padding, so it fixes the payload length: nobody can lengthen or shorten every share of a set and still have it accepted.
- The tag covers the shown-threshold byte, so nobody can add, remove or change a shown threshold across a whole set.

With the default `padTo`, a 16-byte secret makes a 32-byte payload and a 32-byte secret makes a 48-byte payload. That is why the tag and key are 7 bytes each (section 8).

### 2.4 Share check

The last 4 bytes of a share are the first 4 bytes of `SHA-256(label_share || the first 7 + L bytes of the share)`, where `label_share` is the 19 ASCII bytes `secrets.js/v3/share`.

The check depends only on the share itself, so it reveals nothing. Anyone can recompute it. Its job is to catch copying mistakes and to say which share is damaged. It is not protection against deliberate changes; the tag is.

### 2.5 The field

Arithmetic is in GF(2^8) with the reduction polynomial x^8 + x^4 + x^3 + x^2 + 1 (`0x11D`). This is the field 1.x and 2.x use at their default setting of 8 bits. Addition is XOR.

Multiplication, for `a` and `b` from 0 to 255. `0 − x` is taken on integers of at least 8 bits, so `0 − 1` is all one bits and `0 − 0` is zero:

```
mul(a, b):
    r = 0
    repeat 8 times:
        r = r XOR (a AND (0 − (b AND 1)))
        a = ((a << 1) XOR (0x1D AND (0 − (a >> 7)))) AND 0xFF
        b = b >> 1
    return r
```

Check values: `mul(0x02, 0x80) = 0x1D`, `mul(0x53, 0xCA) = 0x8F`, `mul(0xFF, 0xFF) = 0xE2`, inverse of `0x02` is `0x8E`, inverse of `0xFF` is `0xFD`.

The inverse of a non-zero `a` is the `b` with `mul(a, b) = 1`, which is `a` multiplied by itself 254 times over (`a^254`). `a / b` means `mul(a, inverse of b)`. Zero has no inverse and is never divided by: every divisor is the XOR of two different share ids.

Any method that gives the same results is allowed, subject to one rule. **Field arithmetic, the tag computation and every comparison of data or tag bytes must not branch on, or index a table by, a value derived from the secret, the payload, the coefficients or share data.** The form above obeys it. The rule covers the whole of splitting and the whole of combining. Section 4.3 adds a stronger rule for combining. Share ids, the shown threshold, the set id and lengths are public; inverses are only ever taken of values built from share ids.

Converting the hex digits of a share's data to bytes, and bytes to hex digits, is inside the rule, and so is checking that those characters are hex digits: both can be done with a few comparisons turned into masks. The public `hexToBytes` and `bytesToHex` use the same conversion, because callers use them on secrets. Removing ignored characters and recognising the keywords and numbers of the labelled form are done with the platform's text functions and are outside the rule (section 7).

(In JavaScript, write `0 - x`, not `-x`: `-0` is a floating-point value and slows the interpreter in a way that depends on the operand.)

## 3. Splitting

Input: `secret` (1 or more bytes), `n`, `t`, `padTo`, and whether to show the threshold. `n`, `t` and `padTo` must each be a number whose value is whole: 2.0 is accepted, 2.5 and the text `"2"` are not. Any value out of range or of the wrong kind is refused with `ERR_ARGUMENT` before any random byte is drawn.

1. Draw 4 random bytes: the set id.
2. Draw 7 random bytes: the key. If these 7 bytes and the 4 before them are all zero, stop with `ERR_NO_RANDOM` and draw nothing more.
3. Build the payload (section 2.3). Call its length `L`.
4. For each payload byte `p_j`, `j` from 0 to L − 1, in order: draw `t − 1` random bytes. The first drawn is `a_1`, the next `a_2`, and so on. The polynomial for that byte is `f_j(x) = p_j + a_1·x + a_2·x² + … + a_{t−1}·x^{t−1}`.
5. Share `i`, for `i` from 1 to `n`, has id `i` and data bytes `f_0(i), f_1(i), …, f_{L−1}(i)`.
6. Encode each share (section 2.1), append its check, and write it in the text form asked for.

Random bytes must come from the platform's cryptographic generator and must be used as they are. **A coefficient of zero is valid and must not be redrawn.** Every byte value is a field element, so no coefficient is ever rejected.

The check in step 2 is the only one made on the random bytes. A random source that returns without filling the array it was given, such as a test stub or a broken polyfill, yields zeros. The set id and the key would be zero, every coefficient would be zero, and every share's data would be the payload itself: one share would show the secret, with no error. A sound generator gives 11 zero bytes once in 2^88 draws. The check cannot tell a weak generator from a strong one, and a set id that is zero or a key that is zero, alone, is valid.

The order of the draws is fixed so that a given stream of random bytes always gives the same shares. That is what makes test vectors possible. It is 4 bytes of set id, 7 bytes of key, then `t − 1` bytes for payload byte 0, then `t − 1` bytes for payload byte 1, and so on: `11 + L·(t − 1)` bytes in all.

## 4. Combining

Input: a list of share texts.

0. **The list.** It must be an array (a list) of 1 to 255 entries. A single string, or anything else, is not a list. Otherwise: `ERR_ARGUMENT`. This is checked before any entry is looked at.
1. **Decode every share before comparing any.** Take the entries in list order, by position, and apply these checks to each, in this order. The first failure, in the first entry that has one, is the error. Every error from this step carries `index`, the 0-based position of that entry. No error from any other step carries `index`.
   1. Not a string (a number, a null, a missing entry): `ERR_SHARE_FORMAT`.
   2. More than 262,188 characters (code points, section 2.2): `ERR_SHARE_FORMAT`.
   3. Remove the ignored characters (section 2.2). Everything below is about what is left.
   4. First character is `3` to `9`, `a` to `k` or `A` to `K`: `ERR_LEGACY_SHARE`. The rest of the text is not looked at, so `801-abab` is reported as a legacy share. Only these 29 ASCII characters count. (An empty text has no first character and fails check 5.)
   5. If the first character is `v` or `V`, the text is in the labelled form; go to check 6. Otherwise it is in the bare form:
      - Contains a character that is not a hex digit, or has an odd number of characters, or has fewer than 56 or more than 131,094: `ERR_SHARE_FORMAT`.
      - Version byte is not `0x03`: `ERR_SHARE_VERSION`. Go to check 7.
   6. Labelled form:
      - Does not start with `v` or `V`, then a decimal number of 1 to 3 ASCII digits with no leading zero (`0` alone counts as a number), then an underscore: `ERR_SHARE_FORMAT`. So `v`, `v3`, `v04_…` and `v1000_…` are refused here.
      - That number is not 3: `ERR_SHARE_VERSION`. This includes `v0_…` and `v999_…`, complete or not.
      - Does not end with `_end` (in either case): `ERR_SHARE_INCOMPLETE`. This is `v3_` alone, a share cut off anywhere after that, and a complete share with something after it.
      - Does not match the grammar in section 2.2, or the id is over 255, or a threshold is given that is below 2 or over 255, or the data-and-check part has an odd number of digits, fewer than 42 or more than 131,080: `ERR_SHARE_FORMAT`. This includes `v3_end`.
   7. Check does not match (section 2.4): `ERR_SHARE_CHECKSUM`.
   8. Shown threshold of 1, or id of 0: `ERR_SHARE_FORMAT`. (Only the bare form can reach this.)
2. **The shares must agree.** Every share must have the same shown-threshold byte, the same set id and the same data length as the first. Two shares with the same id must have the same data bytes, and the later one is then ignored. The comparison is of decoded bytes, so the same share in two cases, or in two text forms, is a repeat, not a conflict. Otherwise: `ERR_SHARE_MISMATCH`. This is checked over the whole list before step 3.
3. **There must be enough.** Let `k` be the number of different ids.
   - If the threshold is shown and `k` is less than it: `ERR_TOO_FEW_SHARES`, with `needed` (the shown threshold) and `given` (`k`).
   - Otherwise, if `k` is 1: `ERR_TOO_FEW_SHARES`, with `given` of 1 and no `needed`.
4. **Interpolate through all of them.** For each payload byte, the value at `x = 0` of the polynomial through all `k` points is the payload byte (section 4.1).
5. **Verify the tag.** Recompute it from payload bytes 7 to 13 (the key), the shown-threshold byte, the set id and payload bytes 14 to L − 1 (section 2.3). It must equal payload bytes 0 to 6. All 7 bytes must be compared without stopping at the first difference. Otherwise: `ERR_COMBINE_FAILED`.
6. **Read the threshold.** `t` is payload byte 14. It must be at least 2 and at most `k`, and if a threshold is shown it must equal it. Otherwise: `ERR_COMBINE_FAILED`.
7. **Check that the shares lie on one curve.** For every payload byte, all `k` points must lie on one polynomial of degree `t − 1` or less. Put another way: take any `t` of the shares; every other share must equal the value, at its own id, of the polynomial through those `t`. Otherwise: `ERR_COMBINE_FAILED`.
8. **Remove padding.** Skip `0x00` bytes from the end of the payload. The byte before them must be `0x80`, at payload offset 16 or later. Otherwise, including when no such byte exists: `ERR_COMBINE_FAILED`. The secret is payload bytes 15 up to, but not including, that `0x80`.
9. Return the secret.

Notes:

- Steps 5 to 8 give one error code and one message. From the caller's side they are one condition: these shares do not make a valid secret.
- **Steps 4 to 8 say which shares are accepted. They are not the order of work.** An implementation must compute all of them and decide once, doing the same work whatever the shares contain (section 4.3). Looking at the padding before the tag, and stopping there, was what made draft 1 breakable.
- **With the threshold hidden, too few shares cannot be told apart from a wrong share.** Fewer than `t` shares give a payload that is not the real one, and step 5 refuses it. That is the price of not saying how many are needed.

### 4.1 Interpolation

For points `(x_1, y_1) … (x_m, y_m)` and a target `X`:

```
value(X) = XOR over j of  y_j · Π over i ≠ j of (X XOR x_i) / (x_j XOR x_i)
```

Combining uses `X = 0`. Making a new share uses `X = the new id`.

### 4.2 Making another share

Input: a new id, and a list of share texts.

1. The id must be a number whose value is whole, from 1 to 255. Text such as `"4"` is refused. The `labels` option must be true or false if it is given; an option that is absent, or `undefined`, takes its default, and `null` is not absent. Otherwise: `ERR_ARGUMENT`. Both are checked before the shares are looked at, so a wrong id or option is reported even when the shares are bad too.
2. Run steps 0 to 8 of combining, with the same errors, so that a new share is never made from a set that does not verify.
3. Compute each data byte as the value at `X = id` of the polynomial through the shares. (By step 7 they all lie on one polynomial, so any `t` of them, or all of them, give the same value.) Encode the result with the same version, shown-threshold byte and set id, append its check, and write it in the text form asked for, in lower case.

Asking for an id that already exists returns that share, in the text form asked for.

### 4.3 The same work every time

From step 4 up to and including the decision to accept or refuse, the work done by combining, and by making another share, must depend only on the number of different shares `k` and the payload length `L`. It must not depend on the secret, the key, the tag, the threshold, the padding, or on which check fails. So:

- No step returns early. Every check is computed, the results are combined, and one decision is made at the end.
- Step 7 does the same work for every threshold.
- Step 8 reads every payload byte from offset 15 on. It does not stop at the first byte that is not zero.
- The tag comparison reads all 7 bytes.

What comes after the decision is outside the rule, because the caller sees its result anyway: copying out the secret, encoding a new share and computing its check, or building the error. `k` and `L` are public: anyone who sees the shares knows them.

**One way to do it**, which the prototype uses. Sort the shares by id: `x_0 … x_{k−1}`. Keep `high[1 … k−1]`, all zero at the start, across all payload bytes. For each payload byte, with `y_i` the data byte of share `i`:

```
d_i = y_i                                    for i = 0 … k−1
for m = 1 … k−1:
    for i = k−1 down to m:                   downwards: each step needs d_{i−1} as it was
        d_i = (d_i XOR d_{i−1}) / (x_i XOR x_{i−m})
high[m] = high[m] OR d_m                     for m = 1 … k−1

v = d_{k−1}
for i = k−2 down to 0:
    v = (v · (X XOR x_i)) XOR d_i
```

- The `d` values are the polynomial through all `k` points in Newton form: `d_0 + d_1·(X − x_0) + d_2·(X − x_0)(X − x_1) + …`.
- `v` is its value at `X`. With `X = 0` it is the payload byte (step 4). With `X = the new id` it is the new share's data byte.
- Step 7 holds exactly when `high[m]` is zero for every `m` from `t` to `k − 1`. The test must look at every `high[m]` and use `t` only to mask, not to choose how many to look at.
- The divisors are built from share ids, which are public, so their inverses can be computed in any way, a table included.

This takes about `k²/2` multiplications for each payload byte. It accepts exactly the shares that steps 4 to 8 describe; review H proved this and tested it on 15,897 lists.

**What this does not do.** Doing the same operations is not the same as taking the same time. Some processors run the same instructions faster on some values than on others, and when the threshold is below `k` the `d_m` for `m` from `t` up are all zero. Review H measured combining 40 shares on an Apple M3 as about 3% slower at a threshold of 20 than at 2, with identical operations, and could measure no difference with 5 shares. A program in C can ask the processor for data-independent timing; JavaScript cannot. Section 7 states this limit, and section 8 records the remedy that was tried and not adopted.

## 5. Test vectors

`vectors.json` and `vectors-large.json` in `test/fixtures` hold 372 cases. They are the conformance suite.

| List | Cases | What each has |
|---|---|---|
| `split` | 17 + 1 | Secret, threshold, share count, `padTo`, whether the threshold is shown, the exact random byte stream consumed, and the set id, key, payload and shares that must result, in both text forms |
| `splitInvalid` | 20 + 2 | Arguments that `split` must refuse with `ERR_ARGUMENT` before any random byte is drawn, and random byte streams that begin with 11 zero bytes, which it must refuse with `ERR_NO_RANDOM` after drawing exactly those 11 |
| `combine` | 35 + 4 | Shares that must combine to a secret: both text forms, mixed case, every ignored character, repeats, ids out of order, more than the threshold |
| `newShare` | 30 | A set of shares, an id and sometimes options, with the share that must result, or the error with `index`, `needed` and `given` where they apply |
| `invalid` | 253 + 10 | Shares and the error combining must give, with `index`, `needed` and `given` where they apply |

The second number, where a row has one, is the cases in `vectors-large.json`: the largest secret, a share one byte too long, text at and one past the length limit counted three ways, and lists of 255 and 256 entries.

**Supplying the random bytes.** The `split` vectors need the random byte stream to be given. The library has no public way to do that (decision D4). Its tests and the plain conformance script call an internal function that takes the byte source, and that function is not exported from the package.

**Rules that vectors cannot test**, because breaking them gives the same result:

- The same-work rule of section 4.3, which includes not stopping early and comparing the tag in full.
- The no-branch rule of section 2.5.

The library must test the first by instrumenting itself: counting field multiplications, hash calls, hashed bytes and compared bytes up to the decision, and requiring each to be equal for every threshold, for every secret length within one padded length, for every kind of altered share, and whether or not the shares are accepted. The prototype's own tests count multiplications this way, and hash calls and hashed bytes for refused combines; review H counted all of them for both outcomes.

Counting operations cannot show what the processor does with them (section 4.3). Before each release, the time of combining is also measured against the hidden threshold and the outcome, on each engine in section 9, to catch a change that breaks the rule.

Worked example, the first `split` vector (2 of 3, secret `000102…0f`, `padTo` 16, threshold not shown). The random stream is 11 + 32·(2 − 1) = 43 bytes:

```
random    57108747                                                          set id
          823e684051c0d5                                                    key
          4278e7bd65c2e2047d8547738801380c109489a021e7c24f15a7e3e0d7efe5a7  32 coefficients

payload   8558400a71303c 823e684051c0d5 02 000102030405060708090a0b0c0d0e0f 80
          (tag)          (key)          (t) (secret)                         (no zeros needed: 32 bytes)

tag = first 7 bytes of HMAC-SHA-256( key = 823e684051c0d5,
          message = "secrets.js/v3/secret" || 03 || 00 || 57108747
                    || 02 000102030405060708090a0b0c0d0e0f 80 )

payload byte 0 is 0x85 and its coefficient a_1 is 0x42:
    share 1:  0x85 XOR mul(0x42, 1) = 0x85 XOR 0x42 = 0xc7
    share 2:  0x85 XOR mul(0x42, 2) = 0x85 XOR 0x84 = 0x01
    share 3:  0x85 XOR mul(0x42, 3) = 0x85 XOR 0xc6 = 0x43

share 1   03 00 01 57108747 c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27 908665f9
          ver -- id set id   data (32 bytes)                                                  check

labelled  v3_set57108747_share1_c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9_end
```

## 6. API

### 6.1 Main entry: `secrets.js-grempe`

```ts
export function split(
    secret: Uint8Array,
    options: {
        shares: number
        threshold: number
        padTo?: number            // default 16
        showThreshold?: boolean   // default false
        labels?: boolean          // default true
    },
): string[]

export function combine(shares: readonly string[]): Uint8Array

export function newShare(id: number, shares: readonly string[], options?: { labels?: boolean }): string

export function inspect(share: string):
    { format: "v3"; id: number; setId: string; threshold?: number; dataBytes: number }

export function normalizeShare(share: string, options?: { labels?: boolean }): string
export function shareToBytes(share: string): Uint8Array
export function bytesToShare(bytes: Uint8Array, options?: { labels?: boolean }): string

export function hexToBytes(hex: string): Uint8Array
export function bytesToHex(bytes: Uint8Array): string

export class SecretsError extends Error {
    readonly code: SecretsErrorCode
    readonly index?: number    // position of the bad share in the list
    readonly needed?: number   // ERR_TOO_FEW_SHARES, when the threshold is shown
    readonly given?: number    // ERR_TOO_FEW_SHARES
}
```

- `split` returns the shares in id order, 1 to `shares`. It throws `ERR_ARGUMENT` for anything section 3 refuses, and for an option of the wrong type.
- **`labels`** chooses the text form written: `true` (the default) for the labelled form, `false` for bare hex. Every function that reads a share accepts both forms, whatever was asked for when writing.
- **`showThreshold`** puts the threshold in the open, in the header and as `need<t>` in the label. It buys a precise error ("3 needed, 2 given"). The default hides it.
- A `Uint8Array` from another realm (an iframe, a `vm` context, a test environment) and a Node `Buffer` are both accepted. The test uses the built-in type tag, which an object cannot fake, not `instanceof`. The library works on its own copy, taken at the array's true length.
- **Options.** An option that is absent, or `undefined`, takes its default. Anything else of the wrong type is `ERR_ARGUMENT`, `null` included.
- **Hostile callers in the same program.** Options are read once each, and only as the options object's own properties, so nothing planted on `Object.prototype`, as a value or as a getter, can set one or change an error's properties. A list's length is read once and must be a whole number; its entries are then copied, once each and as its own entries only, before any is examined, so a hole is never filled from a prototype. The size of a secret or of a share's bytes is checked before it is copied. If one of the caller's own objects throws when it is read (a getter, a revoked proxy), that error passes through unchanged.
- `combine` and `newShare` take 1 to 255 shares.
- `inspect`, `normalizeShare` and `shareToBytes` take one share, and give `ERR_SHARE_FORMAT` for something that is not a string, as a list entry would.
- `inspect` validates one share's own structure and check, and nothing else. `threshold` is present only when the share shows it, and is then only what that share claims: anyone can relabel a share, and only a successful `combine` verifies the threshold.
- `normalizeShare` validates one share and returns it in canonical text: no ignored characters, lower case, in the form asked for. It converts between the two forms.
- **Old shares.** The main entry never parses a 1.x or 2.x share. `inspect`, `normalizeShare` and `shareToBytes` report one as `ERR_LEGACY_SHARE`, as `combine` does. `extractShareComponents()` in the legacy entry reads them.
- `shareToBytes` and `bytesToShare` convert one share between text and its bytes (section 2.1), validating it. They are what nesting uses (section 6.4). `bytesToShare` gives `ERR_ARGUMENT` for something that is not a `Uint8Array`, and otherwise the errors of checks 5, 7 and 8 of section 4, step 1: `ERR_SHARE_FORMAT` for a wrong length, `ERR_SHARE_VERSION`, `ERR_SHARE_CHECKSUM`, then `ERR_SHARE_FORMAT` for a shown threshold of 1 or an id of 0.
- `hexToBytes` throws `ERR_ARGUMENT` for text that is not an even number of hex digits. It does not ignore whitespace. `bytesToHex` throws `ERR_ARGUMENT` for anything that is not a `Uint8Array`. Neither has a size limit of its own, so input of hundreds of megabytes fails with whatever error the platform gives.
- The caller's secret is never modified. Internal copies of the payload and coefficients are overwritten with zeros before each function returns, including when it throws. The returned secret is the caller's to wipe.
- No function is asynchronous, and there is no shared state. Calls cannot affect each other.
- For the migration guide: 2.x `combine()` returned hex text and 3.0 returns bytes. Code that joins the result into a string, such as `"" + combine(shares)`, will not fail. It will silently produce `"1,2,3"`. Use `bytesToHex()`.

### 6.2 Errors

Every error the library throws is a `SecretsError` with one of these codes. (Two other things can come out of a call: an error thrown by the caller's own object, and a platform limit hit by `hexToBytes` or `bytesToHex` on enormous input. Section 6.1 has both.) **No error message ever contains share or secret material.**

| Code | Meaning |
|---|---|
| `ERR_ARGUMENT` | A wrong type or an out-of-range argument, including an empty list, one of more than 255 shares, or a single string where a list is expected |
| `ERR_NO_RANDOM` | There is no usable random source: `crypto.getRandomValues()` is missing, or the random bytes it returned were all zero (section 3, step 2; in `legacy`, section 6.3). Thrown when `split` or the legacy `share` is called, not when the module loads. Combining needs no random bytes |
| `ERR_SHARE_FORMAT` | The text is not a well-formed share. Has `index` |
| `ERR_SHARE_INCOMPLETE` | A labelled share that does not end with `_end`: it was cut off when copied, or something follows it. Has `index` |
| `ERR_SHARE_VERSION` | A version this library does not know. Has `index` |
| `ERR_SHARE_CHECKSUM` | The share was damaged or mistyped. Has `index` |
| `ERR_LEGACY_SHARE` | The text looks like a 1.x or 2.x share. Has `index`. The message names the `legacy` entry point, and says "looks like", because a new share that lost its first character lands here too |
| `ERR_SHARE_MISMATCH` | The shares are not from the same split |
| `ERR_TOO_FEW_SHARES` | Fewer different shares than the threshold they show (has `needed` and `given`), or a single share of a set that hides its threshold (has `given` only). `needed` is what the shares claim; it is not verified until a combine succeeds |
| `ERR_COMBINE_FAILED` | The shares do not make a valid secret. One message for every cause: too few shares of a set that hides its threshold, a share that was altered, or shares that do not belong together |

`index` is on the five codes marked "Has `index`", and only when the function was given a list. Errors from `inspect`, `normalizeShare`, `shareToBytes` and `bytesToShare`, which take one share, have no `index` property at all. The same goes for `needed` and `given` on errors that do not carry them.

### 6.3 Legacy entry: `secrets.js-grempe/legacy`

```ts
export function share(
    secretHex: string, numShares: number, threshold: number,
    options?: { bits?: number; padLength?: number },   // defaults 8 and 128
): string[]
export function combine(shares: readonly string[]): string          // hex
export function newShare(id: number | string, shares: readonly string[]): string
export function extractShareComponents(share: string): { bits: number; id: number; data: string }
export function str2hex(str: string, bytesPerChar?: number): string
export function hex2str(hex: string, bytesPerChar?: number): string
```

The contract is behavioural, and it is tested, not described:

- For any input of the declared types where 2.1.0 returns a value, `legacy` returns the same value. This covers every `bits` setting from 3 to 20, `combine()` on shares from any 1.x or 2.x version, and `newShare()` over several generations.
- A `shares` argument that is not an array, and an id that is neither a number nor a string, are refused with `ERR_ARGUMENT`. 2.1.0 coerces some of these: `combine(7)` returns an empty string, an object with a `length` is read as a list, and `[3]` is taken as the id 3.
- For any input where 2.1.0 throws, `legacy` throws. The message may differ.
- `share()` refuses a random source that returns only zeros, with `ERR_NO_RANDOM`. This is the legacy form of the check in section 3, and it has two parts. First, after checking its arguments, `share()` draws 16 random bytes that it uses for nothing else, and throws if all are zero: 2.x makes this test of its source in `init()` and `setRNG()`, which `legacy` does not have. Second, it throws once 128 zero bits of coefficients have been drawn in a row within the call, as 2.1.0 does. Nothing is counted from one call to the next, where 2.x keeps its count until `init()`.
- Given the same random bytes for the coefficients, `share()` gives the same shares as 2.1.0 does under Node. (In a browser 2.1.0 draws four bytes for each coefficient; `legacy` draws as 2.1.0 does under Node on every platform.)

What differs from 2.x: `bits` and `padLength` are options instead of `init()` state, coefficients are always uniform, and there is no `init()`, `getConfig()`, `setRNG()` or `random()`. The arithmetic follows the same no-branch, no-table rule as the main entry, for every field size. The legacy functions do not ignore whitespace and know nothing of labels, because 2.1.0 does not.

### 6.4 Nesting

A share can itself be split. Convert one share to bytes and pass those bytes to `split()`:

```ts
const top = split(key, { shares: 3, threshold: 2 })            // any 2 of 3 recover the key
const tier2 = split(shareToBytes(top[0]), { shares: 5, threshold: 3 })
// any 3 of tier2 rebuild top[0], which still needs one more top-level share
const rebuilt = bytesToShare(combine([tier2[4], tier2[0], tier2[2]]))   // === top[0]
```

- Nothing in the format is special to this. Any share of up to 65,520 bytes can be split again, to any depth. With the default padding that is a share of a secret of up to 65,488 bytes.
- Each tier adds 32 bytes with the default padding. A share of a 16-byte secret is 98 characters; a second-tier share of it is 162.
- Each tier is checked on its own. A wrong or damaged sub-share is refused when that tier is combined, before anything reaches the tier above.
- Each tier has its own threshold, key and set id. The upper tier's share stays hidden until enough of the lower tier come together.
- The limits in section 7 apply to each tier separately.

The test vectors include a nested split, and the prototype checks six tiers deep.

## 7. What is and is not protected

"Holder" means someone with fewer than `t` shares of a set.

| Situation | What happens |
|---|---|
| A holder tries to learn the secret | Learns nothing about it beyond what the shares show openly (see the last rows of the next table). This holds against unlimited computing power, provided the platform's random generator is sound |
| Someone tries to learn how many shares are needed | Learns nothing from the shares they hold, unless the splitter chose to show the threshold. The operations of a recovery are the same for every threshold (section 4.3), so counting or coarsely timing it shows nothing. The next table says what precise timing, two shares, and timing the split can show |
| A share is mistyped, cut short or mis-scanned | Refused, and the error says which share in the list. A labelled share that lost its end is reported as incomplete, as long as `v3_` is left. A random change gets through the check with probability 2^-32, and is then caught by the tag |
| Too few shares | Refused. With the threshold shown, the error gives the number needed and the number given |
| Shares from different splits are mixed, even splits of the same secret | Refused |
| One holder changes their share and recomputes its check | Refused when combined. A change gets through with probability about 2^-56 per attempt (about 2^-52 for someone who spends some 2^57 hash computations preparing each attempt), and each attempt needs the other participants to combine with it. **This holds even if the holder already knows the secret**, because they do not know the key |
| A holder tests a guess of the secret | Cannot. Every way of testing a guess needs the key as well |
| A holder feeds changed shares into other people's combines and watches how each fails | Learns nothing from how it fails. Every failure in steps 4 to 8 is the same error after the same work, whatever was changed and whatever the threshold (section 4.3). What someone with two or more shares can learn from whether it fails is in the next table |
| A holder adds, removes or changes the shown threshold, or changes the set id, in the shares they hold | Refused when combined |
| Anyone lengthens or shortens every share of a set | Refused when combined |
| Malformed or hostile input | A `SecretsError`, with the two exceptions in section 6.2. Never a silent wrong result. The work done by `split`, `combine` and `newShare` is bounded: see section 7.1 |

Outside what the library protects against, and the documentation will say so plainly:

| Situation | Why |
|---|---|
| `t` or more holders working together | They hold the secret. That is what the threshold means |
| A participant who sees the other shares before giving their own | They can compute everything alone, the key included, and then forge a share that passes. Preventing this needs a different kind of scheme |
| **Someone with two or more shares changing them together** (one holder with two shares, or holders cooperating) | When `t` is 3 or more, they can shift their shares so that the secret recovered is unchanged but the shares no longer lie on the original curve. While fewer than `t − 1` unaltered shares are in the call, `combine()` still returns the right secret, and `newShare()` makes a share that fails when used with honest shares. Once `t − 1` unaltered shares are in the call, it fails. So the advice is: **give `newShare()` every share you have, and test a new share with shares that were not used to make it**. Whether such a call fails also tells them whether that many honest shares were present, which is a clue to the threshold |
| Someone who can time a recovery very precisely | With identical operations, some processors still take a few percent longer for a higher threshold, when many more shares than the threshold are combined (about 3% with 40 shares on the machine tested; nothing measurable with 5). Seeing it needs timing to within a few microseconds on a machine the attacker has calibrated, and anyone that close to the recovering machine is close to the secret itself |
| Someone who can time the split | Splitting does work in proportion to the threshold, so its duration shows it. That machine also holds the secret itself: split on a machine you trust |
| A threshold shown on a share | `need3` on one share, and `needed` in an error, are what the shares claim. Anyone can relabel a share and recompute its check. Only a successful combine verifies the threshold |
| Any one participant can make recovery fail | A deliberately wrong share with a correct check passes decoding, and `ERR_COMBINE_FAILED` cannot say whose it is. Finding it means trying subsets |
| A dishonest dealer | Whoever splits can hand out shares that combine to different valid secrets in different groups. This is not verifiable secret sharing |
| A weak platform random generator | The library uses `crypto.getRandomValues()` and cannot judge its quality. It refuses only a source whose first bytes are all zero, which is what a stub that fills nothing returns (section 3) |
| Timing and memory side channels | The code follows the rule in section 2.5 and wipes its buffers, but JavaScript engines give no guarantee of constant time or of erased memory. Removing ignored characters and recognising a labelled share use the platform's text functions, whose timing may depend on the text. The length of the secret returned shows in whatever the caller does with it |
| Hiding that a set of shares belongs together | The set id links them on purpose |
| The number of shares made | A share's own number is in the open. Share 5 shows that at least 5 were made |
| The exact length of the secret | Hidden only up to the next multiple of `padTo` |

### 7.1 How much work a call can cost

Splitting does about `n · t · L` field multiplications. Combining `k` shares does about `k²/2 · L`, whether or not it succeeds. Ordinary use is instant. The corners of the allowed ranges are not, and the calls are synchronous, so they block until done.

Measured on this machine (Apple M3 Max, Node 26) with the method the library will use, four bytes at a time. The full tables, and the prototype's much slower figures, are in `tmp/2026-12-29-v3-benchmarks.md`. "Combine" is from exactly the threshold number of shares:

| Secret | Shares | Split | Combine |
|---|---|---|---|
| 32 bytes | 3 of 5 | 0.011 ms | 0.007 ms |
| 32 bytes | 10 of 20 | 0.042 ms | 0.020 ms |
| 32 bytes | 128 of 255 | 2.2 ms | 0.7 ms |
| 1 KiB | 50 of 100 | 5.8 ms | 1.9 ms |
| 65,520 bytes (the largest) | 3 of 5 | 1.4 ms | 1.6 ms |
| 65,520 bytes | 50 of 100 | 0.35 s | 0.12 s |
| 65,520 bytes | 128 of 255 | 2.2 s | 0.7 s (2.5 s with all 255) |
| 65,520 bytes | 255 of 255 | 4.5 s | 2.6 s |

What follows from this:

- The slow rows need a very large secret and a very large number of shares together. To share something big, encrypt it and split the key.
- **How the arithmetic is made fast.** Every multiplication in combining and in splitting is by a value built from share ids, which are public, so the secret bytes only ever need to be shifted, masked and XORed, and that can be done four bytes at a time within the rules of sections 2.5 and 4.3 (`tmp/v3/proto-d4/fast.mjs`; review H checked its arithmetic for every byte, constant and position). The prototype, which multiplies one byte at a time, is about ten times slower. M2 must check the method on every engine in section 9, because engines differ in how they hold 32-bit values.
- A combine that fails costs as much as one that succeeds. That is the price of section 4.3.
- A service that combines shares from people it does not trust should set its own limits on how many shares and how long, below the format's, should limit how often one party can try, and should not run `combine()` on a thread that must stay responsive.

## 8. Choices worth a second look

These are the places where a reviewer is most likely to push back. Each is a deliberate choice, with the alternative noted.

| Choice | Alternative | Why this way |
|---|---|---|
| Threshold hidden by default | Shown by default | It is information an attacker can use to plan, and the library can recover without it. The cost is a vaguer error when shares are missing, so the splitter can opt in to showing it |
| A keyed tag: 7 random key bytes inside the payload | Draft 2's unkeyed hash | Without a key, anyone who knows or guesses the secret can compute the tag, which allowed swapping the secret and testing guesses. SLIP-39 uses the same idea |
| 7-byte tag and 7-byte key | 8 bytes each | With 8, the overhead is 18 bytes and a 16-byte or 32-byte secret spills into another padding block: 32 more characters per share. With 7 it is 16 bytes and they fit exactly. A forgery needs about 2^56 attempts, each one a combine by the victims, against 2^64 (section 7 has the exact figure) |
| 4-byte share check | 8 bytes | It only has to catch accidents; the tag catches the rest |
| Labels written by default | Bare hex by default | A person can see the set, the share number and that the end is there. `labels: false` is one option away, and readers take both |
| Labels are the header fields, in a fixed grammar | Free text around the hex, ignored when reading | Ignored text is unchecked text that people will trust, and it lets two shares pasted together pass as one |
| Payload limit of 65,536 bytes | 4,096 bytes | Settled. The format outlives this library, and 64 KiB leaves room for a private key file or a nested share |
| Default `padTo` of 16 | 8, or 1 | Hides the length of a password to the nearest 16 bytes, as 2.x does. Callers splitting fixed-size keys lose nothing either way |
| Truncated SHA-256 for the share check | CRC-32 | One primitive instead of two. A single wrong digit can still be found by trying every one-digit change, so a "repair" helper can be added later with no change to the format |
| Field polynomial `0x11D` | The AES polynomial `0x11B` | Same field as 1.x and 2.x at 8 bits, so `legacy` and the new format share one implementation and its tests |
| Hex for the data | Base32, Bech32 or word lists | People already copy hex shares. A denser encoding can be added later as another text form of the same bytes, and section 2.2 reserves room for it |
| Set id of 4 bytes | None, relying on the tag | The tag already catches mixed sets. The set id makes the error precise and lets a person sort shares by eye |
| 18 invisible characters ignored as well as whitespace | Whitespace only, or everything Unicode calls ignorable | A person pasting a share cannot see them to remove them, and software adds them: soft hyphens when wrapping, direction marks in right-to-left interfaces, isolates around inserted values. The list is three fixed Unicode properties and four named characters. "Default ignorable" is thousands of characters and changes between Unicode versions |
| Text limit counted in code points | UTF-16 code units | The same in every language. JavaScript has to count, which is only needed for text past the limit in UTF-16 units |
| Combining does the same work whatever the threshold or the outcome | Stop at the first failure, and check only the shares beyond the threshold | The faster way showed the hidden threshold to anyone timing a recovery, and let failures be told apart by how long they took. The cost is about `k²/2` multiplications a byte instead of about `k`, plus `t` for each share beyond the threshold: nothing for ordinary sizes, seconds for hundreds of very large shares (section 7.1) |
| `split` refuses a random source that returns only zeros | Trust the platform's generator completely | Decided on 2026-12-30. A `crypto.getRandomValues()` stub or broken polyfill that fills nothing is a real failure, and its result is shares that each show the secret. 2.x has a check like it. It costs one comparison of 11 bytes that are not secret from the splitter |
| Combining is not blinded | Blind it: mix random values into the shares before the arithmetic and take them out at the end, so the processor never works on rows of zeros | Decided on 2026-12-29. Blinding removed the remaining few-percent timing difference in the test (to within 0.04%), but it protects only the threshold, from an attacker who is already close to the secret, and it would make recovery depend on a random generator and add code to the most critical path. It changes no result, so it can be added later without touching the format or the vectors. The experiment is kept in `tmp/v3/proto-d4/fast.mjs` |
| Text starting with `3` to `9` or `a` to `k` is always reported as an old share | Only when the rest is hex | One simple rule. The cost is that a new labelled share that lost its `v` is reported as old; the message says "looks like" |
| The main entry does not parse old shares | `inspect()` and `normalizeShare()` handle both | One parser for old shares, in the legacy entry, held to 2.1.0 by tests |

## 9. Tooling

Everything below is current as of December 2026. Nothing from the present tool chain carries over: Jasmine, the HTML spec runner, the minify script and the Bower manifest all go.

| Job | Tool | Notes |
|---|---|---|
| Language | TypeScript 7.1, strictest settings | Includes `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `isolatedDeclarations`, `erasableSyntaxOnly` and `verbatimModuleSyntax`. The source uses only syntax that Node, Deno and Bun run directly, so tests run against the source with no build step |
| Build | `tsc` | Emits ES modules and type declarations. No bundler for the package itself |
| Single-file build | esbuild | One minified ES module for `<script type="module">` |
| Tests | Vitest 5 | One suite, run in Node 22, 24 and 26, in Chromium, Firefox and WebKit through Vitest's browser mode with Playwright, and inside the Cloudflare Workers runtime through its Vitest pool |
| Conformance | `vectors.json` and `vectors-large.json` | Every vector in section 5, run by the main suite and by the plain script below |
| Property tests | fast-check 5 | For example: any `t` of `n` shares recover the secret; any changed share throws |
| Documentation samples | Vitest | Every TypeScript sample in the README is type checked and run, every JavaScript sample is run, and what a sample prints must match its `// => ` comments. Every command the README shows must be one the test knows, and the script or file it needs must exist; the commands themselves are run by CI. Code written in a way the test does not check (another kind of fence, an indented block, HTML) fails |
| Differential tests | Vitest, with 2.1.0 and 1.2.0 installed under alias names | `legacy` against the published packages, every `bits` setting |
| Coverage | V8 coverage through Vitest | **100% of lines, branches, functions and statements in `src/`, enforced in CI, with no exclusions** (section 1.1) |
| Mutation tests | Stryker 10 | Changes the code and checks that a test fails. Run weekly and before each release. It measures whether the tests would notice a bug, which coverage does not |
| Instrumented tests | Vitest | Count multiplications, hash calls and compared bytes to show that combining does the same work whatever the shares contain (sections 4.3 and 5) |
| Timing tests | A script, run before each release on each engine | Time combining against the hidden threshold and, for lists that are refused, against which check fails, interleaved and repeated. A difference of more than a few percent within accepted lists, or within refused lists, means the same-work rule has been broken. A refused call may take longer than an accepted one by what the engine needs to make and throw the error, which comes after the decision (section 4.3) and tells an observer only what the error tells the caller. Not part of ordinary CI, where shared machines are too noisy |
| Other runtimes | A plain script with no test framework | Runs the test vectors and a round trip under Deno, Bun and the Hermes engine that React Native uses. Deno and Bun run in CI. Hermes runs on a developer's machine after `npm run build:hermes`, because there is no prebuilt Hermes to install |
| Lint and format | Biome 2 | One tool for both |
| Package checks | publint and Are The Types Wrong | Catch "types pass, import fails" before publishing |
| Bundler checks | webpack, Vite, esbuild and Rollup | Build a small app with each, then run it |
| CI | GitHub Actions | Actions pinned by commit, least-privilege permissions, CodeQL, Dependabot |
| Releases | npm trusted publishing with provenance | From a signed tag, in a protected environment that needs your approval |
| Package manager | npm, with a lockfile | No runtime dependencies. Development dependencies are kept to the tools in this table |

The 145 existing specs are not ported one for one. Their behaviour is covered in two ways: the differential tests hold `legacy` to whatever 2.1.0 does, and new Vitest suites cover the new API.

## 10. Not in 3.0

- A denser text encoding, or a binary form for QR codes.
- Correcting a damaged share (3.0 detects damage; it does not repair it).
- Verifiable secret sharing, or any defence against holders who change their shares together.
- Blinding of the combining arithmetic (section 8).
- Free-text notes inside a share.
- Fields other than GF(2^8) in the new format.
- A full written specification of the old share format. `legacy` is held to 2.1.0 by tests.

## 11. Review record

**Draft 1, review A: try to break the format.** Files in `tmp/v3/review-a/`.

- Found that draft 1 looked at the padding before verifying the tag. One share of a 2-of-3 set recovered a 16-byte secret in about 2,100 failed combines. Reproduced. Fixed in draft 2 by verifying the tag first.
- Found that a holder who knows the secret could replace it, that a set could be re-issued at another length, and that the 1 MiB limit allowed calls lasting many minutes.

**Draft 1, review B: implement from the text alone.** Files in `tmp/v3/review-b/`.

- A Python implementation matched all 18 vectors on its first run. Of 30 deliberately wrong implementations, 15 still passed.

**Draft 2, review C: implement from the text alone.** Files in `tmp/v3/review-c/`.

- A fresh Python implementation matched all 69 vectors on its first run, and found no wrong number in the text. Reproduced.
- Of 112 deliberately wrong implementations, 36 passed every vector while behaving differently. Each now has a vector.
- Found sentences with two readings: a string in place of a list, a `newShare` id of 1.5 or `"4"`, the error a refused split gives, and two size statements true only for some `padTo`. All are reworded.

**Draft 2, review D: try to break the format.** Files in `tmp/v3/review-d/`.

- Found no way to recover the secret or the tag. Over 250,560 calls of 63 kinds, the error, the hash calls and the compared bytes were identical for every kind of altered share.
- Found that two holders can change their shares together and be accepted. Reproduced. Inherent in this kind of scheme; now stated in section 7.
- Found that a known-secret swap survives extra honest shares when the attacker holds several shares; that guesses of the secret could be tested without the victim noticing; and that about 2^32 attempts against an automated combiner force a forgery. Reproduced. The keyed tag in draft 3 removes all three: in the prototype, 0 of 2,000 swap attempts are accepted.
- Found three inputs that crashed the prototype or gave a wrong result: a list with a hole, a `DataView` posing as a `Uint8Array`, and a `Uint8Array` with a faked length. All three are handled in the draft 3 prototype and specified in sections 4 and 6.1.

**Draft 3, review E: implement from the text alone.** Files in `tmp/v3/review-e/`.

- A fresh Python implementation passed 184 of 185 vectors on its first run and needed no fix. The one failure was a vector that lacked `needed` and `given`. Reproduced; the vector is corrected.
- Found no wrong number in sections 2 to 6.
- Of 337 deliberately wrong implementations, 109 passed every vector while behaving differently: 60 about which characters are ignored or mark an old share, 49 about other rules. Each now has a vector.
- Found ten sentences with two readings, and that section 7 overstated what a cut-off share reports. All are reworded.

**Draft 3, review F: try to break the format.** Files in `tmp/v3/review-f/`.

- Found no way to recover the secret, the key or the tag, no forgery cheaper than guessing the 56-bit key, and no wrong secret returned in 450,597 combines with fewer than `t` colluding shares. A holder of one share saw identical results and identical work across 67,200 calls of 60 kinds.
- Found that the hidden threshold showed in the work of a combine that had enough shares, and that a holder of two shares can tell "exactly `t`" from "more than `t`" by whether it fails. Reproduced. Combining now does the same work for every threshold (section 4.3), and section 7 states what the outcome can show.
- Found that case-insensitive matching in other languages would accept non-ASCII letters and digits, and that the two ways of counting text length gave different errors. Reproduced. Section 2.2 is explicit and there are vectors.
- Found four hostile-caller cases the prototype mishandled, and that options were read from `Object.prototype`. Reproduced. Fixed in the prototype and specified in section 6.1.
- Found that `inspect()` and `normalizeShare()` on old shares did not match the text. The main entry now reports old shares instead of parsing them.
- Measured a 15 to 55 nanosecond difference in decoding time between shares with different contents, from the hex conversion. The hex conversion is now inside the no-branch rule.
- Confirmed draft 3's timing figures and the 2^-56 claim, with the refinement now in section 7. (The table in section 7.1 has been measured again since.)

**Draft 4, review G: check the fixes.** Files in `tmp/v3/review-g/`.

- Recomputed 49 numbers in the text: none wrong. Confirmed the 43 ignored characters against the Unicode properties in Node (Unicode 17.0), and that the prototype ignores exactly those out of all 1,114,112 code points.
- The reviewer E implementation, with a runner that can pass options, passed 343 of 343.
- Found that the prototype's defence against values planted on `Object.prototype` did not cover getters, and that a hole in a list could be filled from a prototype. Reproduced. Both are fixed and tested.
- Found that section 7 was wrong for three or more colluders: the call fails only once `t − 1` unaltered shares are present, not whenever more than `t` shares are given. Reproduced. Reworded.
- Found 7 of review E's gaps still without a vector, 8 more rules of draft 4 without one, eleven sentences with two readings and four stale labels. All are dealt with; there are now 367 vectors.

**Draft 4, after review G.** You asked whether combining should do constant work. It now does (section 4.3). My own checks of that change, before review H:

- All 367 vectors pass unchanged, including every vector about which shares are accepted. The vectors were written for the earlier method.
- Reviewer E's Python implementation, which uses the earlier method, agrees on all 367.
- The new test of work done: 46 combines of 7 shares, covering every threshold from 2 to 7, every kind of altered share and both outcomes, each do exactly 6,198 multiplications. Secrets of 1 to 16 bytes in one padded length do the same work.
- Every kind of altered share still fails with the same error after the same number of hash calls and hashed bytes.

**Draft 4, review H: the constant-work change.** Files in `tmp/v3/review-h/`.

- Proved the claim in section 4.3, and compared the new code against its own literal implementation of steps 0 to 8 on 15,897 lists, four ways each: no difference. 367 of 367 vectors pass.
- Counted work for combining: identical for every threshold, every kind of altered share and both outcomes, in six shapes. Review F's threshold-leak experiment now shows one amount of work per number of shares, where draft 3 showed up to eight.
- Checked the four-bytes-at-a-time arithmetic for every byte, constant and position, and that its split gives the same shares as the prototype on 264 splits.
- **Found that time still showed the threshold with identical operations**: about 3% between thresholds of 2 and 20 with 40 shares, caused by the processor running faster on zeros. Reproduced. Its blinding experiment removed the difference, and my own re-run with blinding showed none (within 0.04%). You decided not to adopt blinding: it protects only the threshold, from an attacker already close to the secret, at the cost of making recovery need a random generator. Sections 4.3 and 7 state the remaining difference, and section 8 records the choice.
- Found that `newShare` does more work when it accepts (it encodes the share), so the rule in 4.3 now ends at the decision. Found that timing a split shows the threshold; section 7 says so.
- Not checked: other engines and processors. Chrome's engine holds 32-bit values differently from Node's, which could matter to the fast method. M2 must test each.
Other checks by the prototype's own tests (`tmp/v3/proto-d4/check.mjs`, all passing):

- 3,000 random round trips across both text forms; every one-character change and deletion of a share in both forms is refused; of all 65,536 UTF-16 code units exactly the 43 listed are ignored.
- Ten builds of 1.x and 2.x accept none of 4,800 calls with new shares, and 3,600 old shares are all reported as legacy.

**After approval, 2026-12-29.** Editorial changes only, with none to the format, the API or the vectors:

- Section 9 gained the "Documentation samples" row, at the maintainer's request: every code sample in the README must be tested.
- Section 9, "Other runtimes": the check on Hermes runs on a developer's machine and not in CI.
- The test vectors are now in `test/fixtures`, and the text says so. A note near the top says what the `tmp/` paths are.

**After approval, 2026-12-30.** Three changes, each decided by the maintainer:

- **Section 3, step 2:** `split` stops with `ERR_NO_RANDOM` when the set id and the key it drew are all zero. The format is unchanged, and all 367 earlier vectors are unchanged. Five vectors were added, three that must split and two that must be refused, for 372.
- **Section 6.2:** `ERR_NO_RANDOM` now also covers a random source that returned only zeros.
- **Section 6.3:** `legacy` matches 2.1.0 for inputs of the declared types. A list of shares that is not an array, and an id that is neither a number nor a string, are refused. `legacy` keeps 2.1.0's check for 128 zero bits in a row.
- **Section 6.3, the same day, after an independent review of the legacy code:** the review showed that the count of 128 zero bits alone lets a source that fills nothing through when a call draws fewer than 128 bits, as with a small `padLength`: the shares then equal the secret. `share()` now also draws 16 bytes at the start of each call and refuses a source that gives 16 zeros, as 2.x does in `init()`, and the count no longer carries from one call to the next. This was decided during the night under the maintainer's standing instruction for small matters, and is listed for the maintainer to confirm.
- **Section 9, "Timing tests", the same day:** the row said to time combining "against the outcome". Section 4.3 binds the work up to and including the decision, and a refused call then throws an error, which costs the engine 2 to 3 microseconds that an accepted call does not spend: 12% of a combine of 5 shares of a 32-byte secret. The row now compares accepted lists with one another and refused lists with one another. Editorial, to agree with section 4.3; also listed for the maintainer to confirm.
