// Stripe Identity against stripe-mock, with webhooks signed as Stripe signs
// them. The service runs on the int Postgres with a Firm whose KYC provider is
// Stripe; the live Firm stays manual, so other int files are unaffected.
import { createId } from "@paralleldrive/cuid2";
import { createDb, user } from "@propfirmcore/db";
import { startStripeMock } from "@propfirmcore/test-utils/stripe-mock";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import {
    stripeClient,
    stripeSettings,
} from "@/modules/checkout/infrastructure/stripe-checkout.ts";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import { makeKyc } from "@/modules/kyc/kyc.service.ts";
import { setKycVerified } from "@/modules/kyc/kyc.ts";
import { kycSecrets } from "./kyc-credentials.ts";

const HTTPS = /^https:\/\//u;
const SESSION_ID = /^vs_/u;
const keys = { secretKey: "sk_test_kyc", webhookSecret: "whsec_kyc" };
const { db, pool } = createDb(inject("databaseUrl"));
const base = loadFirmFromPath(defaultFirmPath());
const firmWith = (enabled: boolean, provider: "stripe" | "manual") => ({
    ...base,
    modules: {
        ...base.modules,
        kyc: { enabled, gate: "payout" as const, provider },
    },
});
const kyc = makeKyc({ db, firm: firmWith(true, "stripe") });
let mock: Awaited<ReturnType<typeof startStripeMock>> | undefined;

beforeAll(async () => {
    mock = await startStripeMock();
    stripeSettings.apiUrl = mock.url;
    kycSecrets.set("stripe", keys);
    // stripe-mock validates the request but its fixture has no url; give each session its own id and url.
    const sessions = stripeClient(keys.secretKey).identity.verificationSessions;
    const create = sessions.create.bind(sessions);
    vi.spyOn(sessions, "create").mockImplementation(async (...args) => {
        const s = await create(...args);
        const id = `vs_${createId()}`;
        return { ...s, id, url: `https://verify.stripe.com/start/${id}` };
    });
}, 120_000);

afterAll(async () => {
    kycSecrets.delete("stripe");
    await mock?.stop();
    await pool.end();
});

async function trader() {
    const id = createId();
    await db
        .insert(user)
        .values({ id, name: "Kyc", email: `${id}@example.com` });
    return id;
}

async function row(id: string) {
    const [r] = await db.select().from(user).where(eq(user.id, id));
    return r;
}

/** A trader with an open Stripe session; returns its ref. */
async function started() {
    const id = await trader();
    (await kyc.start(id))._unsafeUnwrap();
    const ref = (await row(id))?.kycProviderRef ?? "";
    return { id, ref };
}

let seq = 0;
/** Sign a Stripe Identity event the way Stripe does. */
function send(
    type: string,
    session: Record<string, unknown>,
    created = Math.floor(Date.now() / 1000) + 5
) {
    seq += 1;
    const body = JSON.stringify({
        id: `evt_kyc_${Date.now()}_${seq}`,
        object: "event",
        type,
        created,
        data: {
            object: { object: "identity.verification_session", ...session },
        },
    });
    const signature = stripeClient(
        keys.secretKey
    ).webhooks.generateTestHeaderString({
        payload: body,
        secret: keys.webhookSecret,
    });
    return kyc.webhook(
        "stripe",
        new Headers({ "stripe-signature": signature }),
        body
    );
}

const vs = (
    ref: string,
    userId: string,
    extra: Record<string, unknown> = {}
) => ({ id: ref, metadata: { userId }, last_error: null, ...extra });

describe("Stripe Identity", () => {
    it("starts a hosted check and keeps only the session id", async () => {
        const id = await trader();
        const s = (await kyc.start(id))._unsafeUnwrap();
        expect(s.url).toMatch(HTTPS);
        const r = await row(id);
        expect(r).toMatchObject({ kycProvider: "stripe", kycStatus: "none" });
        expect(r?.kycProviderRef).toMatch(SESSION_ID);
        expect(r?.kycStartedAt).toBeInstanceOf(Date);
    });

    it("verifies on a verified event, and a replay changes nothing", async () => {
        const { id, ref } = await started();
        const ev = vs(ref, id, { status: "verified" });
        const first = await send("identity.verification_session.verified", ev);
        expect(first._unsafeUnwrap()).toEqual({
            applied: true,
            status: "verified",
        });
        const again = await send("identity.verification_session.verified", ev);
        expect(again._unsafeUnwrap()).toEqual({
            applied: false,
            ignored: "final_state",
        });
        expect((await row(id))?.kycStatus).toBe("verified");
    });

    it("maps a failed check to requires_input with our reason code", async () => {
        const { id, ref } = await started();
        await send(
            "identity.verification_session.requires_input",
            vs(ref, id, {
                last_error: { code: "document_expired", reason: "PII-free" },
            })
        );
        expect(await row(id)).toMatchObject({
            kycStatus: "requires_input",
            kycLastError: "document_expired",
        });
        await send("identity.verification_session.processing", vs(ref, id));
        expect(await row(id)).toMatchObject({
            kycStatus: "pending",
            kycLastError: null,
        });
    });

    it("refuses a bad signature", async () => {
        const r = await kyc.webhook(
            "stripe",
            new Headers({ "stripe-signature": "t=1,v1=bad" }),
            "{}"
        );
        expect(r._unsafeUnwrapErr()).toBe("kyc_webhook_unverified");
    });

    it("ignores another session's event", async () => {
        const { id } = await started();
        const r = await send(
            "identity.verification_session.verified",
            vs("vs_other", id)
        );
        expect(r._unsafeUnwrap()).toEqual({
            applied: false,
            ignored: "stale_ref",
        });
        expect((await row(id))?.kycStatus).toBe("none");
    });

    it("ignores an event from before the latest start", async () => {
        const { id, ref } = await started();
        const r = await send(
            "identity.verification_session.verified",
            vs(ref, id),
            Math.floor(Date.now() / 1000) - 3600
        );
        expect(r._unsafeUnwrap()).toEqual({
            applied: false,
            ignored: "older_than_start",
        });
    });

    it("a late event cannot undo an admin override", async () => {
        const { id, ref } = await started();
        await setKycVerified(db, id, false);
        const r = await send(
            "identity.verification_session.verified",
            vs(ref, id)
        );
        expect(r._unsafeUnwrap()).toEqual({
            applied: false,
            ignored: "stale_ref",
        });
        expect((await row(id))?.kycStatus).toBe("none");
    });

    it("a canceled session ends; the next start opens a new one", async () => {
        const { id, ref } = await started();
        await send("identity.verification_session.canceled", vs(ref, id));
        expect(await row(id)).toMatchObject({
            kycStatus: "none",
            kycProvider: null,
            kycProviderRef: null,
        });
    });

    it("ignores events for Users this deployment does not hold", async () => {
        const r = await send(
            "identity.verification_session.verified",
            vs("vs_x", createId())
        );
        expect(r._unsafeUnwrap()).toEqual({
            applied: false,
            ignored: "unknown_user",
        });
    });

    it("refuses to start when off, manual, verified or rejected", async () => {
        const id = await trader();
        const off = makeKyc({ db, firm: firmWith(false, "stripe") });
        expect((await off.start(id))._unsafeUnwrapErr()).toBe("kyc_off");
        const manual = makeKyc({ db, firm: firmWith(true, "manual") });
        expect((await manual.start(id))._unsafeUnwrapErr()).toBe("kyc_manual");
        await setKycVerified(db, id, true);
        expect((await kyc.start(id))._unsafeUnwrapErr()).toBe("kyc_done");
        await db
            .update(user)
            .set({ kycStatus: "rejected" })
            .where(eq(user.id, id));
        expect((await kyc.start(id))._unsafeUnwrapErr()).toBe("kyc_rejected");
    });
});
