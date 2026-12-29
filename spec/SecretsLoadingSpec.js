/*eslint-env node, browser, jasmine */
/*global describe, it, expect */

// How the library finds a random source in the environments it is loaded in.
//
// These specs evaluate the file under a controlled set of globals, so they
// only run under Node.js.

if (typeof require === "function" && typeof module === "object") {
    describe("Loading", function() {
        "use strict"

        var fs = require("fs")
        var path = require("path")
        var nodeCrypto = require("crypto")
        // SECRETS_JS selects the build under test, for example secrets.min.js.
        var src = fs.readFileSync(
            path.join(__dirname, "..", process.env.SECRETS_JS || "secrets.js"),
            "utf8"
        )

        var webCrypto = {
            getRandomValues: function(arr) {
                var bytes = nodeCrypto.randomBytes(arr.length * 4),
                    i

                for (i = 0; i < arr.length; i++) {
                    arr[i] = bytes.readUInt32LE(i * 4)
                }

                return arr
            }
        }

        var nodeLike = {
            randomBytes: function(n) {
                return nodeCrypto.randomBytes(n)
            }
        }

        // Evaluates the library with exactly the globals given in `env`.
        // Anything not given does not exist. In particular, when env.window
        // is not given, `window` is an undeclared name, as it is in a web
        // worker, and referring to it throws a ReferenceError.
        //   env.kind        "commonjs", "amd" or "global"
        //   env.required    what require("crypto") returns (commonjs)
        //   env.root        the object `this` refers to (global)
        //   env.window, env.self, env.globalThis, env.global
        function load(env) {
            var mod = { exports: {} },
                names = ["module", "exports", "require", "define", "sjcl"],
                values,
                defined,
                define,
                scopes = ["window", "self", "globalThis", "global"],
                i

            if (env.kind === "amd") {
                define = function(deps, factory) {
                    defined = factory()
                }
                define.amd = {}
            }

            values = [
                env.kind === "commonjs" ? mod : undefined,
                env.kind === "commonjs" ? mod.exports : undefined,
                function() {
                    return env.required
                },
                define,
                undefined
            ]

            for (i = 0; i < scopes.length; i++) {
                // `window` is only declared when the environment has one.
                if (scopes[i] !== "window" || env.window) {
                    names.push(scopes[i])
                    values.push(env[scopes[i]])
                }
            }

            /*eslint-disable no-new-func */
            Function.apply(null, names.concat(src)).apply(
                env.root || {},
                values
            )
            /*eslint-enable no-new-func */

            if (env.kind === "amd") {
                return defined
            }

            return env.kind === "commonjs" ? mod.exports : env.root.secrets
        }

        function roundTrips(lib) {
            var key = lib.random(256),
                shares = lib.share(key, 5, 3)

            return lib.combine(shares.slice(1, 4)) === key
        }

        it("has no `window` in these specs unless one is given", function() {
            expect(typeof window).toEqual("undefined")
        })

        it("uses crypto.randomBytes() from require('crypto') under CommonJS", function() {
            var lib = load({ kind: "commonjs", required: nodeLike })

            expect(lib.getConfig().typeCSPRNG).toEqual("nodeCryptoRandomBytes")
            expect(roundTrips(lib)).toEqual(true)
        })

        it("prefers require('crypto') over window.crypto when both work", function() {
            var lib = load({
                kind: "commonjs",
                required: nodeLike,
                window: { crypto: webCrypto }
            })

            expect(lib.getConfig().typeCSPRNG).toEqual("nodeCryptoRandomBytes")
        })

        it("uses window.crypto in a page, however it is loaded", function() {
            var kinds = ["commonjs", "amd", "global"],
                lib,
                i

            for (i = 0; i < kinds.length; i++) {
                lib = load({
                    kind: kinds[i],
                    required: {},
                    root: {},
                    window: { crypto: webCrypto }
                })

                expect(lib.getConfig().typeCSPRNG).toEqual(
                    "browserCryptoGetRandomValues"
                )
                expect(roundTrips(lib)).toEqual(true)
            }
        })

        it("loads where there is no window, such as a web worker", function() {
            // Before 1.2.0 each of these threw
            // "ReferenceError: window is not defined" while loading.
            var kinds = ["commonjs", "amd", "global"],
                lib,
                i

            for (i = 0; i < kinds.length; i++) {
                lib = load({
                    kind: kinds[i],
                    required: {},
                    root: {},
                    self: { crypto: webCrypto }
                })

                expect(lib.getConfig().typeCSPRNG).toEqual(
                    "browserCryptoGetRandomValues"
                )
                expect(roundTrips(lib)).toEqual(true)
            }
        })

        it("finds the global scope as globalThis or global as well", function() {
            var names = ["globalThis", "global"],
                env,
                i

            for (i = 0; i < names.length; i++) {
                env = { kind: "amd" }
                env[names[i]] = { crypto: webCrypto }
                expect(load(env).getConfig().typeCSPRNG).toEqual(
                    "browserCryptoGetRandomValues"
                )
            }
        })

        it("prefers window over the other names for the global scope", function() {
            var used = "",
                marked = function(name) {
                    return {
                        crypto: {
                            getRandomValues: function(arr) {
                                used = name
                                return webCrypto.getRandomValues(arr)
                            }
                        }
                    }
                },
                lib = load({
                    kind: "amd",
                    window: marked("window"),
                    self: marked("self"),
                    globalThis: marked("globalThis")
                })

            lib.random(32)
            expect(used).toEqual("window")
        })

        it("falls back when require('crypto') returns nothing at all", function() {
            var values = [undefined, null, false, 0, ""],
                i,
                lib

            for (i = 0; i < values.length; i++) {
                lib = load({
                    kind: "commonjs",
                    required: values[i],
                    self: { crypto: webCrypto }
                })
                expect(lib.getConfig().typeCSPRNG).toEqual(
                    "browserCryptoGetRandomValues"
                )
            }
        })

        it("still refuses to load when there is no random source anywhere", function() {
            expect(function() {
                load({ kind: "amd" })
            }).toThrowError("Initialization failed.")

            expect(function() {
                load({ kind: "commonjs", required: {} })
            }).toThrowError("Initialization failed.")

            expect(function() {
                load({ kind: "commonjs", required: {}, self: {} })
            }).toThrowError("Initialization failed.")

            expect(function() {
                load({ kind: "commonjs", required: {}, window: { crypto: {} } })
            }).toThrowError("Initialization failed.")
        })

        it("does not accept a global crypto object that is stuck at zero", function() {
            expect(function() {
                load({
                    kind: "amd",
                    self: {
                        crypto: {
                            getRandomValues: function(arr) {
                                return arr
                            }
                        }
                    }
                })
            }).toThrowError(/Output is always zero/)
        })
    })
}
