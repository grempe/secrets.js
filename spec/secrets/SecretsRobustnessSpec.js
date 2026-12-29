/*eslint-env node, browser, jasmine */
/*global secrets, describe, it, expect, beforeEach */

describe("Robustness", function() {
    "use strict"

    var key

    beforeEach(function() {
        secrets.init()
        key = secrets.random(128)
    })

    describe("a failed init()", function() {
        var badArguments = [[2], [21], [1.5], ["8"], [-8], [8, "nope"]]

        it("leaves the previous configuration in place", function() {
            var before, i

            secrets.init(10)
            before = secrets.getConfig()

            for (i = 0; i < badArguments.length; i++) {
                /*eslint-disable no-loop-func */
                expect(function() {
                    secrets.init.apply(secrets, badArguments[i])
                }).toThrowError()
                /*eslint-enable no-loop-func */
                expect(secrets.getConfig()).toEqual(before)
            }
        })

        it("leaves the library able to share and combine", function() {
            var shares, i

            for (i = 0; i < badArguments.length; i++) {
                /*eslint-disable no-loop-func */
                expect(function() {
                    secrets.init.apply(secrets, badArguments[i])
                }).toThrowError()
                /*eslint-enable no-loop-func */

                shares = secrets.share(key, 5, 3)
                expect(secrets.combine(shares.slice(0, 3))).toEqual(key)
            }
        })

        it("does not make a later combine() return a wrong secret", function() {
            // Before the fix the configuration was empty after the failed
            // call, and combine() parsed the shares with the wrong id width.
            var shares = secrets.share(key, 5, 3)

            expect(function() {
                secrets.init(2)
            }).toThrowError()

            expect(secrets.combine(shares.slice(2, 5))).toEqual(key)
        })

        it("keeps a custom RNG that was set before the call", function() {
            var calls = 0

            secrets.setRNG(function(bits) {
                var out = "",
                    i

                calls++

                for (i = 0; i < bits; i++) {
                    out += (i + calls) % 2
                }

                return out
            })

            expect(function() {
                secrets.init(2)
            }).toThrowError()

            calls = 0
            secrets.share(key, 3, 2)
            expect(calls).toBeGreaterThan(0)
        })
    })

    describe("combine()", function() {
        it("throws when shares have different lengths", function() {
            var shares = secrets.share(key, 5, 3)

            expect(function() {
                secrets.combine([shares[0], shares[1], shares[2].slice(0, -2)])
            }).toThrowError("Mismatched shares: Different lengths.")

            expect(function() {
                secrets.combine([shares[0], shares[1].slice(0, -1), shares[2]])
            }).toThrowError("Mismatched shares: Different lengths.")

            expect(function() {
                secrets.combine([shares[0] + "00", shares[1], shares[2]])
            }).toThrowError("Mismatched shares: Different lengths.")
        })

        it("throws when shares of two secrets with different padding are mixed", function() {
            var short = secrets.share(key, 3, 2),
                long = secrets.share(key, 3, 2, 1024)

            expect(function() {
                secrets.combine([short[0], long[1]])
            }).toThrowError("Mismatched shares: Different lengths.")
        })

        it("still accepts the same share more than once", function() {
            var shares = secrets.share(key, 5, 3)

            expect(
                secrets.combine([shares[0], shares[0], shares[1], shares[2]])
            ).toEqual(key)

            // Hex digits may be written in either case.
            expect(
                secrets.combine([
                    shares[0],
                    shares[1],
                    shares[0].toUpperCase(),
                    shares[2],
                    shares[1].toUpperCase()
                ])
            ).toEqual(key)
        })

        it("throws when two shares have the same id and different data", function() {
            var message = "Mismatched shares: Different data for the same id.",
                shares = secrets.share(key, 5, 3),
                other = secrets.share(secrets.random(128), 5, 3),
                last = shares[1].slice(-1),
                altered = shares[1].slice(0, -1) + (last === "0" ? "1" : "0")

            // A share of another secret, whichever of the two comes first.
            expect(function() {
                secrets.combine(shares.concat([other[0]]))
            }).toThrowError(message)

            expect(function() {
                secrets.combine([other[0]].concat(shares))
            }).toThrowError(message)

            // A copy of a share with one digit changed.
            expect(function() {
                secrets.combine([shares[0], shares[1], shares[2], altered])
            }).toThrowError(message)

            expect(function() {
                secrets.newShare(9, [shares[0], altered, shares[1], shares[2]])
            }).toThrowError(message)
        })

        it("throws a clear error for a share that is not a string", function() {
            var values = [42, null, undefined, {}, ["801ab"]],
                i

            for (i = 0; i < values.length; i++) {
                /*eslint-disable no-loop-func */
                expect(function() {
                    secrets.combine([values[i]])
                }).toThrowError("Invalid share : Share must be a string.")
                /*eslint-enable no-loop-func */
            }
        })
    })

    describe("extractShareComponents()", function() {
        it("throws a clear error for a share that is not a string", function() {
            expect(function() {
                secrets.extractShareComponents(42)
            }).toThrowError("Invalid share : Share must be a string.")

            expect(function() {
                secrets.extractShareComponents()
            }).toThrowError("Invalid share : Share must be a string.")
        })

        it("never puts the share in an error message", function() {
            var share = secrets.share(key, 3, 2)[0],
                data = share.slice(3),
                broken = [
                    "Z" + share.slice(1),
                    "2" + share.slice(1),
                    share.slice(0, 1) + "zz" + data,
                    share.slice(0, 1) + "00" + data,
                    share + "zz",
                    share.slice(0, 3) + "g" + data,
                    " " + share,
                    share + " ",
                    "0" + share.slice(1)
                ],
                threw = 0,
                i

            for (i = 0; i < broken.length; i++) {
                try {
                    secrets.extractShareComponents(broken[i])
                } catch (e) {
                    threw++
                    expect(e.message.indexOf(data)).toEqual(-1)
                    expect(e.message.indexOf(data.slice(0, 8))).toEqual(-1)
                }
            }

            expect(threw).toEqual(broken.length)
        })
    })

    describe("newShare()", function() {
        it("throws the documented error when the id is missing", function() {
            var shares = secrets.share(key, 3, 2)

            expect(function() {
                secrets.newShare(undefined, shares)
            }).toThrowError(
                "Invalid 'id' or 'shares' Array argument to newShare()."
            )

            expect(function() {
                secrets.newShare(null, shares)
            }).toThrowError(
                "Invalid 'id' or 'shares' Array argument to newShare()."
            )
        })
    })
})
