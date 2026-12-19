import { createId } from "@paralleldrive/cuid2";
import { createDb, user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, inject, it } from "vitest";
import { kycOf, kycVerifiedOf, setKycVerified } from "./kyc.ts";

const { db, pool } = createDb(inject("databaseUrl"));
afterAll(() => pool.end());

async function userInSession() {
    const id = createId();
    await db.insert(user).values({
        id,
        name: "Kyc",
        email: `${id}@example.com`,
        kycStatus: "requires_input",
        kycProvider: "stripe",
        kycProviderRef: "vs_123",
        kycStartedAt: new Date(),
        kycLastError: "document_expired",
    });
    return id;
}

describe("admin KYC override", () => {
    it("verifies from any state and clears the provider session", async () => {
        const id = await userInSession();
        expect(await kycVerifiedOf(db, id)).toBe(false);
        expect((await setKycVerified(db, id, true))._unsafeUnwrap()).toBe(
            "verified"
        );
        const [row] = await db.select().from(user).where(eq(user.id, id));
        expect(row).toMatchObject({
            kycStatus: "verified",
            kycProvider: null,
            kycProviderRef: null,
            kycStartedAt: null,
            kycLastError: null,
        });
        expect(row?.kycUpdatedAt).toBeInstanceOf(Date);
        expect(await kycVerifiedOf(db, id)).toBe(true);
    });

    it("unverify returns the User to none", async () => {
        const id = await userInSession();
        await setKycVerified(db, id, true);
        await setKycVerified(db, id, false);
        expect(await kycOf(db, id)).toEqual({
            status: "none",
            provider: null,
            lastError: null,
        });
    });

    it("unknown User is not_found", async () => {
        const r = await setKycVerified(db, createId(), true);
        expect(r._unsafeUnwrapErr()).toBe("not_found");
    });
});
