import type Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { toKycEvent } from "./stripe-identity.ts";

const ev = (type: string, object: Record<string, unknown>) =>
    ({
        id: "evt_1",
        type,
        created: 1_700_000_000,
        data: { object },
    }) as unknown as Stripe.Event;

describe("toKycEvent", () => {
    it("maps statuses and keeps only ids and codes", () => {
        const e = toKycEvent(
            ev("identity.verification_session.requires_input", {
                id: "vs_1",
                metadata: { userId: "u1" },
                last_error: { code: "selfie_face_mismatch", reason: "x" },
                verified_outputs: { first_name: "PII" },
            })
        );
        expect(e).toEqual({
            type: "identity.verification_session.requires_input",
            userId: "u1",
            ref: "vs_1",
            refs: ["vs_1"],
            status: "requires_input",
            error: "selfie_mismatch",
            providerCode: "selfie_face_mismatch",
            occurredAt: new Date(1_700_000_000_000),
        });
    });

    it("unknown codes become other; verified carries no error", () => {
        expect(
            toKycEvent(
                ev("identity.verification_session.requires_input", {
                    id: "vs_1",
                    client_reference_id: "u1",
                    last_error: { code: "under_supported_age" },
                })
            )?.error
        ).toBe("other");
        expect(
            toKycEvent(
                ev("identity.verification_session.verified", {
                    id: "vs_1",
                    metadata: { userId: "u1" },
                })
            )
        ).toMatchObject({ status: "verified", error: null });
    });

    it("ignores other events and sessions without a user", () => {
        expect(
            toKycEvent(
                ev("identity.verification_session.created", { id: "vs_1" })
            )
        ).toBeNull();
        expect(
            toKycEvent(
                ev("identity.verification_session.verified", { id: "vs_1" })
            )
        ).toBeNull();
    });
});
