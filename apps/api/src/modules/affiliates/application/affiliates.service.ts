import type { AffiliateMe } from "@propfirmcore/contracts/affiliates";
import { event } from "@propfirmcore/telemetry";
import type { Result } from "neverthrow";
import { err, ok } from "neverthrow";
import type { Infra } from "@/container.ts";
import { newReferralCode } from "@/modules/affiliates/domain/referral-code.ts";
import {
    activeAffiliateByCode,
    affiliateOut,
    findAffiliate,
    insertAffiliate,
    listReferrals,
} from "@/modules/affiliates/infrastructure/affiliates.repo.ts";
import {
    earningsOf,
    listEntries,
} from "@/modules/affiliates/infrastructure/ledger.repo.ts";
import type { CreatedAtQuery } from "@/shared/pagination.ts";

// A clash needs two equal draws from 32^8; a few tries is plenty.
const codeAttempts = 5;

export function makeAffiliates({ db, firm }: Pick<Infra, "db" | "firm">) {
    /** The signed-in User as an Affiliate; not_found when not opted in or the module is off. */
    async function me(
        userId: string
    ): Promise<Result<AffiliateMe, "not_found">> {
        event.set({ "app.affiliate.id": userId });
        const row = firm.modules.affiliates
            ? await findAffiliate(db, userId)
            : undefined;
        return row ? ok(affiliateOut(row)) : err("not_found" as const);
    }

    return {
        me,

        /** A code that attributes now, for the trader site to keep. */
        async code(
            raw: string
        ): Promise<Result<{ code: string; cookieDays: number }, "not_found">> {
            const row = firm.modules.affiliates
                ? await activeAffiliateByCode(db, raw)
                : undefined;
            event.set({ "app.referral.code_valid": !!row });
            return row
                ? ok({ code: row.code, cookieDays: firm.affiliates.cookieDays })
                : err("not_found" as const);
        },

        /** Users who signed up through the caller's code. */
        async referrals(userId: string, page: CreatedAtQuery) {
            const self = await me(userId);
            return self.isErr()
                ? err(self.error)
                : ok(await listReferrals(db, userId, page));
        },

        /** The caller's ledger totals. */
        async earnings(userId: string) {
            const self = await me(userId);
            return self.isErr()
                ? err(self.error)
                : ok(await earningsOf(db, userId, firm.checkout.currency));
        },

        /** The caller's ledger entries. */
        async entries(userId: string, page: CreatedAtQuery) {
            const self = await me(userId);
            return self.isErr()
                ? err(self.error)
                : ok(await listEntries(db, userId, page));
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
