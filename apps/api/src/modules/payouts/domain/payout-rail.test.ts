import { describe, expect, it } from "vitest";
import {
    attemptKey,
    parseAttemptKey,
    railTransition,
} from "./payout-rail.port.ts";

describe("railTransition", () => {
    it("moves the current attempt of a sending payout", () => {
        expect(
            railTransition(
                { status: "sending", attempt: 2 },
                { attempt: 2, outcome: "sent" }
            )
        ).toBe("paid");
        expect(
            railTransition(
                { status: "sending", attempt: 2 },
                { attempt: 2, outcome: "failed" }
            )
        ).toBe("approved");
    });

    it("ignores a stale attempt, so a late failure cannot reopen a live send", () => {
        expect(
            railTransition(
                { status: "sending", attempt: 2 },
                { attempt: 1, outcome: "failed" }
            )
        ).toBeNull();
    });

    it("ignores reports once the payout left sending", () => {
        for (const status of ["pending", "approved", "paid", "rejected"]) {
            expect(
                railTransition(
                    { status, attempt: 1 },
                    { attempt: 1, outcome: "sent" }
                )
            ).toBeNull();
        }
    });
});

describe("attempt keys", () => {
    it("round-trips ids that contain colons", () => {
        expect(parseAttemptKey(attemptKey("a:b", 3))).toEqual({
            payoutId: "a:b",
            attempt: 3,
        });
    });

    it("refuses keys without a positive attempt", () => {
        expect(parseAttemptKey("abc")).toBeNull();
        expect(parseAttemptKey("abc:0")).toBeNull();
        expect(parseAttemptKey(":1")).toBeNull();
    });
});
