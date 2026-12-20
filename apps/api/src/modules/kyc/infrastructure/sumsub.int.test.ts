import { createHmac } from "node:crypto";
import { createId } from "@paralleldrive/cuid2";
import { createDb, user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import { makeKyc } from "@/modules/kyc/kyc.service.ts";
import { setKycVerified } from "@/modules/kyc/kyc.ts";
import { kycSecrets } from "./kyc-credentials.ts";

const keys = {
    appToken: "sbx:app-token",
    secretKey: "secret-key-1",
    webhookSecret: "hook-secret-1",
    levelName: "basic-kyc-level",
};
const { db, pool } = createDb(inject("databaseUrl"));
const base = loadFirmFromPath(defaultFirmPath());
const kyc = makeKyc({
    db,
    firm: {
        ...base,
        modules: {
            ...base.modules,
            kyc: { enabled: true, gate: "payout", provider: "sumsub" },
        },
    },
});

beforeAll(() => {
    kycSecrets.set("sumsub", keys);
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
        Response.json({ url: "https://in.sumsub.com/websdk/p/abc" })
    );
});
afterAll(async () => {
    kycSecrets.delete("sumsub");
    vi.restoreAllMocks();
    await pool.end();
});

const stamp = (d: Date) => d.toISOString().replace("T", " ").replace("Z", "");

function send(
    type: string,
    userId: string,
    extra: Record<string, unknown> = {}
) {
    const body = JSON.stringify({
        type,
        applicantId: `app_${userId}`,
        externalUserId: userId,
        createdAtMs: stamp(new Date(Date.now() + 5000)),
        ...extra,
    });
    const digest = createHmac("sha256", keys.webhookSecret)
        .update(body)
        .digest("hex");
    return kyc.webhook(
        "sumsub",
        new Headers({
            "x-payload-digest": digest,
            "x-payload-digest-alg": "HMAC_SHA256_HEX",
        }),
        body
    );
}

async function row(id: string) {
    const [r] = await db.select().from(user).where(eq(user.id, id));
    return r;
}

async function started() {
    const id = createId();
    await db.insert(user).values({ id, name: "S", email: `${id}@example.com` });
    (await kyc.start(id))._unsafeUnwrap();
    return id;
}

describe("Sumsub", () => {
    it("swaps our user ref for the applicant id on the first webhook", async () => {
        const id = await started();
        expect((await row(id))?.kycProviderRef).toBe(`user:${id}`);
        await send("applicantPending", id);
        expect(await row(id)).toMatchObject({
            kycStatus: "pending",
            kycProviderRef: `app_${id}`,
        });
        await send("applicantReviewed", id, {
            reviewResult: { reviewAnswer: "GREEN" },
        });
        expect((await row(id))?.kycStatus).toBe("verified");
    });

    it("a final rejection sticks; a later GREEN changes nothing", async () => {
        const id = await started();
        await send("applicantReviewed", id, {
            reviewResult: {
                reviewAnswer: "RED",
                reviewRejectType: "FINAL",
                rejectLabels: ["FORGERY"],
            },
        });
        expect(await row(id)).toMatchObject({
            kycStatus: "rejected",
            kycLastError: "other",
        });
        const late = await send("applicantReviewed", id, {
            reviewResult: { reviewAnswer: "GREEN" },
        });
        expect(late._unsafeUnwrap()).toEqual({
            applied: false,
            ignored: "final_state",
        });
    });

    it("after an override and a restart, the same applicant matches again", async () => {
        const id = await started();
        await send("applicantPending", id);
        await setKycVerified(db, id, false);
        (await kyc.start(id))._unsafeUnwrap();
        expect((await row(id))?.kycProviderRef).toBe(`user:${id}`);
        await send("applicantReviewed", id, {
            reviewResult: {
                reviewAnswer: "RED",
                reviewRejectType: "RETRY",
                rejectLabels: ["SELFIE_MISMATCH"],
            },
        });
        expect(await row(id)).toMatchObject({
            kycStatus: "requires_input",
            kycLastError: "selfie_mismatch",
        });
    });
});
