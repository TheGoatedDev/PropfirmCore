import { createId } from "@paralleldrive/cuid2";
import { createDb, user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, inject, test as it } from "vitest";
import type { KycEvent } from "@/modules/kyc/domain/kyc.port.ts";
import { applyKycEvent } from "./apply-kyc-event.ts";

const { db, pool } = createDb(inject("databaseUrl"));

afterAll(() => pool.end());

const started = new Date("2026-05-01T10:00:00.000Z");
const at = (s: number) => new Date(started.getTime() + s * 1000);

async function pendingUser() {
    const id = createId();
    await db.insert(user).values({
        id,
        name: "Kyc",
        email: `${id}@example.com`,
        kycStatus: "pending",
        kycProvider: "stripe",
        kycProviderRef: "vs_1",
        kycStartedAt: started,
        kycUpdatedAt: started,
    });
    return id;
}

function ev(
    userId: string,
    status: KycEvent["status"],
    occurredAt: Date
): KycEvent {
    return {
        error: status === "requires_input" ? "document_unreadable" : null,
        occurredAt,
        providerCode: null,
        ref: "vs_1",
        refs: ["vs_1"],
        status,
        type: status,
        userId,
    };
}

async function statusOf(id: string) {
    const [row] = await db
        .select({ status: user.kycStatus })
        .from(user)
        .where(eq(user.id, id));
    return row?.status;
}

describe("kyc event order", () => {
    it("a late pending from earlier in the session does not undo requires_input", async () => {
        const id = await pendingUser();

        await applyKycEvent(db, "stripe", ev(id, "requires_input", at(20)));
        const late = await applyKycEvent(
            db,
            "stripe",
            ev(id, "pending", at(10))
        );

        expect(late.applied).toBe(false);
        expect(await statusOf(id)).toBe("requires_input");
    });

    it("a newer event still moves the user", async () => {
        const id = await pendingUser();

        await applyKycEvent(db, "stripe", ev(id, "requires_input", at(10)));
        await applyKycEvent(db, "stripe", ev(id, "pending", at(20)));

        expect(await statusOf(id)).toBe("pending");
    });
});
