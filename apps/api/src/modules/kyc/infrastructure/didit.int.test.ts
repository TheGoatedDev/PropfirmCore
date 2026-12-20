import { createHmac } from "node:crypto";
import { createId } from "@paralleldrive/cuid2";
import { createDb, user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import { makeKyc } from "@/modules/kyc/kyc.service.ts";
import { kycSecrets } from "./kyc-credentials.ts";

const keys = {
    apiKey: "didit-api-key",
    webhookSecret: "didit-webhook-secret",
    workflowId: "11111111-2222-4333-8444-555555555555",
};
const { db, pool } = createDb(inject("databaseUrl"));
const base = loadFirmFromPath(defaultFirmPath());
const kyc = makeKyc({
    db,
    firm: {
        ...base,
        modules: {
            ...base.modules,
            kyc: { enabled: true, gate: "payout", provider: "didit" },
        },
    },
});

beforeAll(() => {
    kycSecrets.set("didit", keys);
    vi.spyOn(globalThis, "fetch").mockImplementation(() => {
        const id = createId();
        return Promise.resolve(
            Response.json({
                session_id: id,
                url: `https://verify.didit.me/session/${id}`,
            })
        );
    });
});
afterAll(async () => {
    kycSecrets.delete("didit");
    vi.restoreAllMocks();
    await pool.end();
});

function send(sessionId: string, userId: string, status: string) {
    const body = JSON.stringify({
        session_id: sessionId,
        status,
        vendor_data: userId,
        created_at: Math.floor(Date.now() / 1000) + 5,
    });
    return kyc.webhook(
        "didit",
        new Headers({
            "x-signature": createHmac("sha256", keys.webhookSecret)
                .update(body)
                .digest("hex"),
            "x-timestamp": String(Math.floor(Date.now() / 1000)),
        }),
        body
    );
}

const rowOf = async (id: string) =>
    (await db.select().from(user).where(eq(user.id, id)))[0];

describe("Didit", () => {
    it("Kyc Expired sends a verified User back to verify again", async () => {
        const id = createId();
        await db
            .insert(user)
            .values({ id, name: "D", email: `${id}@example.com` });
        (await kyc.start(id))._unsafeUnwrap();
        const ref = (await rowOf(id))?.kycProviderRef ?? "";
        await send(ref, id, "Approved");
        expect((await rowOf(id))?.kycStatus).toBe("verified");
        const declined = await send(ref, id, "Declined");
        expect(declined._unsafeUnwrap()).toEqual({
            applied: false,
            ignored: "final_state",
        });
        await send(ref, id, "Kyc Expired");
        expect(await rowOf(id)).toMatchObject({
            kycStatus: "requires_input",
            kycLastError: "document_expired",
        });
    });
});
