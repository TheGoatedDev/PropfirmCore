import { createHmac } from "node:crypto";
import { createId } from "@paralleldrive/cuid2";
import { createDb, user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import { makeKyc } from "@/modules/kyc/kyc.service.ts";
import { kycSecrets } from "./kyc-credentials.ts";

const keys = {
    apiKey: "veriff-api-key",
    sharedSecret: "veriff-shared-secret",
    baseUrl: "https://api-eu.veriff.com",
};
const { db, pool } = createDb(inject("databaseUrl"));
const base = loadFirmFromPath(defaultFirmPath());
const kyc = makeKyc({
    db,
    firm: {
        ...base,
        modules: {
            ...base.modules,
            kyc: { enabled: true, gate: "payout", provider: "veriff" },
        },
    },
});

beforeAll(() => {
    kycSecrets.set("veriff", keys);
    vi.spyOn(globalThis, "fetch").mockImplementation(() => {
        const id = createId();
        return Promise.resolve(
            Response.json({
                status: "success",
                verification: { id, url: `https://alchemy.veriff.com/v/${id}` },
            })
        );
    });
});
afterAll(async () => {
    kycSecrets.delete("veriff");
    vi.restoreAllMocks();
    await pool.end();
});

function decide(sessionId: string, userId: string, status: string) {
    const body = JSON.stringify({
        status: "success",
        verification: {
            id: sessionId,
            status,
            vendorData: userId,
            decisionTime: new Date(Date.now() + 5000).toISOString(),
        },
    });
    return kyc.webhook(
        "veriff",
        new Headers({
            "x-auth-client": keys.apiKey,
            "x-hmac-signature": createHmac("sha256", keys.sharedSecret)
                .update(body)
                .digest("hex"),
        }),
        body
    );
}

const refOf = async (id: string) =>
    (await db.select().from(user).where(eq(user.id, id)))[0];

describe("Veriff", () => {
    it("a restart opens a new session; the old one's decision is stale", async () => {
        const id = createId();
        await db
            .insert(user)
            .values({ id, name: "V", email: `${id}@example.com` });
        (await kyc.start(id))._unsafeUnwrap();
        const first = (await refOf(id))?.kycProviderRef ?? "";
        await decide(first, id, "resubmission_requested");
        (await kyc.start(id))._unsafeUnwrap();
        const second = (await refOf(id))?.kycProviderRef ?? "";
        expect(second).not.toBe(first);
        const stale = await decide(first, id, "approved");
        expect(stale._unsafeUnwrap()).toEqual({
            applied: false,
            ignored: "stale_ref",
        });
        await decide(second, id, "approved");
        expect((await refOf(id))?.kycStatus).toBe("verified");
    });
});
