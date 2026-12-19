import type { Actor } from "@propfirmcore/access/server";
import { roleHasPermission } from "@propfirmcore/access/server";
import { fromMinor, toMinor } from "@propfirmcore/contracts/shared";
import { event } from "@propfirmcore/telemetry";
import { err, ok } from "neverthrow";
import type { Infra } from "@/container.ts";
import { markCommissionPaid } from "@/modules/affiliates/application/mark-commission-paid.ts";
import { staffActPlan } from "@/modules/affiliates/domain/scope.ts";
import {
    adminView,
    findAffiliateWithUser,
    insertAdjustment,
    listAffiliatesAdmin,
    setAffiliateDisabled,
} from "@/modules/affiliates/infrastructure/admin.repo.ts";
import { listEntries } from "@/modules/affiliates/infrastructure/ledger.repo.ts";
import type { CreatedAtQuery } from "@/shared/pagination.ts";

/** Staff work on Affiliates (ADR 0032). Works while the module is off. */
export function makeAffiliatesAdmin({ db, firm }: Pick<Infra, "db" | "firm">) {
    const { currency } = firm.checkout;
    const canList = (who: Actor) =>
        roleHasPermission(who.role, "affiliate", "list");

    async function view(userId: string) {
        const row = await findAffiliateWithUser(db, userId);
        return row
            ? ok(await adminView(db, row, currency))
            : err("not_found" as const);
    }

    async function plan(
        who: Actor,
        action: "adjust" | "pay" | "disable",
        userId: string
    ) {
        event.set({ "app.affiliate.id": userId });
        return staffActPlan(
            who,
            action,
            await findAffiliateWithUser(db, userId)
        );
    }

    return {
        async list(who: Actor, page: CreatedAtQuery) {
            if (!canList(who)) {
                return err("forbidden" as const);
            }
            return ok(await listAffiliatesAdmin(db, page, currency));
        },

        async get(who: Actor, userId: string) {
            if (!canList(who)) {
                return err("forbidden" as const);
            }
            event.set({ "app.affiliate.id": userId });
            return await view(userId);
        },

        async entries(who: Actor, userId: string, page: CreatedAtQuery) {
            if (!canList(who)) {
                return err("forbidden" as const);
            }
            const found = await findAffiliateWithUser(db, userId);
            return found
                ? ok(await listEntries(db, userId, page))
                : err("not_found" as const);
        },

        async adjust(
            who: Actor,
            userId: string,
            input: { amount: number; note: string }
        ) {
            const allowed = await plan(who, "adjust", userId);
            if (allowed.isErr()) {
                return err(allowed.error);
            }
            const id = await insertAdjustment(db, {
                affiliateId: userId,
                amount: fromMinor(input.amount, currency),
                currency,
                note: input.note,
                staffId: who.id,
            });
            event.set({
                "app.commission.id": id,
                "app.commission.kind": "adjustment",
            });
            return view(userId);
        },

        async setDisabled(who: Actor, userId: string, disabled: boolean) {
            const allowed = await plan(who, "disable", userId);
            if (allowed.isErr()) {
                return err(allowed.error);
            }
            await setAffiliateDisabled(db, userId, disabled);
            return view(userId);
        },

        async pay(who: Actor, userId: string) {
            const allowed = await plan(who, "pay", userId);
            if (allowed.isErr()) {
                return err(allowed.error);
            }
            const done = await markCommissionPaid(db, firm, userId, who.id);
            return done.map((p) => ({
                id: p.id,
                affiliateId: userId,
                amount: toMinor(p.amount, p.currency),
                currency: p.currency.toUpperCase(),
                createdAt: p.createdAt.toISOString(),
            }));
        },
    };
}

export type AffiliatesAdmin = ReturnType<typeof makeAffiliatesAdmin>;
