import { createId } from "@paralleldrive/cuid2";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import { createDb, user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, inject, test as it } from "vitest";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import type { KycAdapter } from "@/modules/kyc/domain/kyc.port.ts";
import { startVerification } from "./start-verification.ts";

const { db, pool } = createDb(inject("databaseUrl"));
const base = loadFirmFromPath(defaultFirmPath());
const firm: FirmConfig = {
    ...base,
    modules: {
        ...base.modules,
        kyc: { ...base.modules.kyc, enabled: true, provider: "stripe" },
    },
};

afterAll(() => pool.end());

describe("start verification", () => {
    it("two clicks at once open one session", async () => {
        const id = createId();
        await db.insert(user).values({
            id,
            name: "Kyc",
            email: `${id}@example.com`,
        });
        // Stripe-like: resumes the session it is given, else opens a new one.
        let opened = 0;
        const adapter = {
            start: async ({ resumeRef }: { resumeRef: string | null }) => {
                await new Promise((r) => setTimeout(r, 50));
                if (resumeRef) {
                    return { ref: resumeRef, url: "u" };
                }
                opened += 1;
                return { ref: `vs_${opened}`, url: "u" };
            },
        } as unknown as KycAdapter;

        const [a, b] = await Promise.all([
            startVerification(db, firm, id, () => adapter),
            startVerification(db, firm, id, () => adapter),
        ]);

        expect(a.isOk() && b.isOk()).toBe(true);
        expect(opened).toBe(1);
        const [row] = await db
            .select({ ref: user.kycProviderRef })
            .from(user)
            .where(eq(user.id, id));
        expect(row?.ref).toBe("vs_1");
    });
});
