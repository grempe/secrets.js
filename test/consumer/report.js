// What the stand-in application does with the library, as one line of JSON.
// Every way of loading the library must give the same line: the source, the
// packed package, each bundler's build of the application, and the two
// single-file builds. So nothing in it may depend on the random bytes that
// split() and share() draw: only what comes back out of them is reported.

// The first two shares of the worked example in section 5 of the
// specification, one in each text form, and the third as the library must
// make it from them.
const ONE = "v3_set57108747_share1_c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9_end"
const TWO = "0300025710874701a8936dbba9e58ac47fceb7cdd7721821370c5947d59e962359d0d1becdd8d36cfa2efa"

// Two of the three shares that version 2.1.0 made of the text "hi".
const OLD = ["80132afcfe38ac93429cf046bb3f0373b94", "80356ec4c3883465c7b4c0cbdca0d8b4d71"]

export function report(main, legacy) {
    const error = new main.SecretsError("ERR_SHARE_CHECKSUM", "from the application", { index: 3 })
    // What a call throws: the properties of the library's error, or the
    // text of anything else. An error is known by its name here, and
    // `sameClass` below says whether instanceof knows it as well.
    const thrownBy = (call) => {
        try {
            call()
        } catch (thrown) {
            return thrown
        }
        return undefined
    }
    const codeOf = (call) => {
        const thrown = thrownBy(call)
        return thrown instanceof Error && thrown.name === "SecretsError" ? { ...thrown } : String(thrown)
    }
    const secret = main.hexToBytes("00ff10")
    const shares = main.split(secret, { shares: 4, threshold: 3, showThreshold: true })
    const oldShares = legacy.share(legacy.str2hex("hi"), 5, 3)
    return JSON.stringify({
        main: Object.keys(main).sort(),
        legacy: Object.keys(legacy).sort(),
        error: {
            isError: error instanceof Error,
            name: error.name,
            message: error.message,
            own: { ...error },
        },
        format3: {
            combined: main.bytesToHex(main.combine([ONE, TWO])),
            inspected: main.inspect(ONE),
            bare: main.normalizeShare(ONE, { labels: false }),
            labelled: main.normalizeShare(TWO),
            third: main.newShare(3, [TWO, ONE]),
            bytes: main.bytesToShare(main.shareToBytes(TWO)) === main.normalizeShare(TWO),
            damaged: codeOf(() => main.combine([ONE, TWO.replace("01a8", "01a9")])),
            tooFew: codeOf(() => main.combine([ONE])),
            legacyShare: codeOf(() => main.combine(OLD)),
            split: shares.map((share) => main.inspect(share).id),
            needed: codeOf(() => main.combine(shares.slice(2))),
            roundTrip: main.bytesToHex(main.combine(shares.slice(1))),
            another: main.bytesToHex(main.combine([main.newShare(200, shares), shares[0], shares[3]])),
        },
        formatOfVersion2: {
            combined: legacy.hex2str(legacy.combine(OLD)),
            fourth: legacy.newShare(4, OLD),
            parts: legacy.extractShareComponents(OLD[0]),
            roundTrip: legacy.hex2str(legacy.combine(oldShares.slice(2))),
            refused: codeOf(() => legacy.share("xyz", 5, 3)),
        },
        // Whether an error thrown by each entry point is an instance of the
        // SecretsError class that the main entry point exports.
        sameClass: {
            main: thrownBy(() => main.combine([])) instanceof main.SecretsError,
            legacy: thrownBy(() => legacy.share("xyz", 5, 3)) instanceof main.SecretsError,
        },
    })
}
