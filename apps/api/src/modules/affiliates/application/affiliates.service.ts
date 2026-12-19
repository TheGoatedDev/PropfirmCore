import type { AffiliateMe } from "@propfirmcore/contracts/affiliates";
import { event } from "@propfirmcore/telemetry";
import type { Result } from "neverthrow";
import { err, ok } from "neverthrow";
import type { Infra } from "@/container.ts";
import { newReferralCode } from "@/modules/affiliates/domain/referral-code.ts";
import {
    affiliateOut,
    findAffiliate,
    insertAffiliate,
} from "@/modules/affiliates/infrastructure/affiliates.repo.ts";

// A clash needs two equal draws from 32^8; a few tries is plenty.
const codeAttempts = 5;

export function makeAffiliates({ db, firm }: Pick<Infra, "db" | "firm">) {
    return {
        /** The signed-in User as an Affiliate; not_found when not opted in or the module is off. */
        async me(userId: string): Promise<Result<AffiliateMe, "not_found">> {
            event.set({ "app.affiliate.id": userId });
            const row = firm.modules.affiliates
                ? await findAffiliate(db, userId)
                : undefined;
            return row ? ok(affiliateOut(row)) : err("not_found" as const);
        },

        /** Opt in. Idempotent: a second call returns the same code. */
        async join(
            userId: string
        ): Promise<
            Result<{ affiliate: AffiliateMe; created: boolean }, "not_found">
        > {
            event.set({ "app.affiliate.id": userId });
            if (!firm.modules.affiliates) {
                return err("not_found" as const);
            }
            for (let i = 0; i < codeAttempts; i += 1) {
                // biome-ignore lint/performance/noAwaitInLoops: retry on a code clash
                const created = await insertAffiliate(
                    db,
                    userId,
                    newReferralCode()
                );
                const row = await findAffiliate(db, userId);
                if (row) {
                    event.set({ "app.affiliate.code_created": created });
                    return ok({ affiliate: affiliateOut(row), created });
                }
            }
            throw new Error("no free referral code");
        },
    };
}

export type Affiliates = ReturnType<typeof makeAffiliates>;
