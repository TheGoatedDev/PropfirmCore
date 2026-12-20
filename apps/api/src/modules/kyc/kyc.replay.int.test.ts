// Replays every Quint ITF trace of packages/specs/kyc.qnt against the real KYC
// services on Postgres. Turbo runs `^traces` first, so the files match the
// current spec. The test plays the provider (an adapter that opens or resumes
// sessions, and the events it sends) and the clock; the services play themselves.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createId } from "@paralleldrive/cuid2";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { KycStatus } from "@propfirmcore/contracts/kyc";
import { createDb, user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, inject, test as it } from "vitest";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import { applyKycEvent } from "@/modules/kyc/application/apply-kyc-event.ts";
import { startVerification } from "@/modules/kyc/application/start-verification.ts";
import type { KycAdapter } from "@/modules/kyc/domain/kyc.port.ts";
import { setKycVerified } from "@/modules/kyc/kyc.ts";

const TRACES = join(process.cwd(), "../../packages/specs/traces");

type Itf = { "#bigint": string } | { "#tup": Itf[] } | string | boolean;
const int = (v: Itf) => Number((v as { "#bigint": string })["#bigint"]);
const vars = (s: Record<string, unknown>) =>
    Object.fromEntries(
        Object.entries(s).map(([k, v]) => [k.split("::").at(-1), v as Itf])
    );
const pick = (s: Record<string, unknown>, name: string) =>
    (s["mbt::nondetPicks"] as Record<string, { value: Itf }>)[name]?.value;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

const files = readdirSync(TRACES).filter(
    (file) => file.startsWith("kyc_") && file.endsWith(".itf.json")
);

describe("kyc spec conformance", () => {
    it("traces exist", () => expect(files.length).toBeGreaterThan(0));

    it.each(files)("%s", async (file) => {
        const { states } = JSON.parse(readFileSync(join(TRACES, file), "utf8"));
        const userId = createId();
        await db.insert(user).values({
            id: userId,
            name: "Kyc replay",
            email: `${userId}@example.com`,
        });
        // Spec session n is provider ref `s<n>`; a resume hands back the same one.
        let next = 1;
        const adapter = {
            start: ({ resumeRef }: { resumeRef: string | null }) => {
                const ref = resumeRef ?? `s${next}`;
                if (!resumeRef) {
                    next += 1;
                }
                return Promise.resolve({
                    ref,
                    url: "https://provider.example/session",
                });
            },
        } as unknown as KycAdapter;
        // Event times: spec clock -> the real time the provider sent it.
        const sentAt = new Map<number, Date>();

        for (const raw of states.slice(1)) {
            const s = vars(raw);
            const action = s.actionTaken as string;
            // biome-ignore lint/performance/noAwaitInLoops: a trace is a sequence of steps
            await sleep(3);
            switch (action) {
                case "start":
                    (
                        await startVerification(db, firm, userId, () => adapter)
                    )._unsafeUnwrap();
                    break;
                case "providerEvent":
                    sentAt.set(int(s.clock) - 1, new Date());
                    break;
                case "deliver": {
                    const [sv, atv, stv] = (
                        pick(raw, "e") as { "#tup": Itf[] }
                    )["#tup"] as [Itf, Itf, Itf];
                    const session = int(sv);
                    const at = sentAt.get(int(atv));
                    const status = stv as KycStatus;
                    if (!at) {
                        throw new Error("delivered an event never sent");
                    }
                    const ref = `s${session}`;
                    await applyKycEvent(db, "stripe", {
                        error: status === "requires_input" ? "other" : null,
                        occurredAt: at,
                        providerCode: null,
                        ref,
                        refs: [ref],
                        status,
                        type: status,
                        userId,
                    });
                    break;
                }
                case "admin":
                    await setKycVerified(db, userId, pick(raw, "v") === true);
                    break;
                default:
                    throw new Error(`unknown action ${action}`);
            }

            const at = `state ${raw["#meta"].index} after ${action}`;
            const [row] = await db
                .select({ status: user.kycStatus, ref: user.kycProviderRef })
                .from(user)
                .where(eq(user.id, userId));
            expect(row?.status, at).toBe(s.status);
            const ref = int(s.ref);
            expect(row?.ref ?? null, at).toBe(ref === 0 ? null : `s${ref}`);
        }
    });
});
