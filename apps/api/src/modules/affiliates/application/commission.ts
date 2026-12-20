import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { payments, Tx } from "@propfirmcore/db";
import { affiliates, commissionEntries, user } from "@propfirmcore/db";
import { event } from "@propfirmcore/telemetry";
import { and, eq } from "drizzle-orm";
import {
    commissionAmount,
    commissionMove,
    inCommissionWindow,
} from "@/modules/affiliates/domain/commission.ts";

type Payment = typeof payments.$inferSelect;

/**
 * The Commission side of a Payment moving `from` → `to`, inside the
 * payment's transaction and row lock (ADR 0034).
 */
export async function applyCommission(
    tx: Tx,
    firm: FirmConfig,
    payment: Payment,
    from: string,
    to: string
): Promise<void> {
    const [current] = await tx
        .select()
        .from(commissionEntries)
        .where(
            and(
                eq(commissionEntries.paymentId, payment.id),
                eq(commissionEntries.kind, "commission")
            )
        )
        .limit(1);
    const move = commissionMove(
        from,
        to,
        current?.status
            ? { status: current.status, paid: current.payoutId !== null }
            : null
    );
    if (move.accrue) {
        await accrue(tx, firm, payment);
        return;
    }
    if (!(current && move.status)) {
        return;
    }
    await tx
        .update(commissionEntries)
        .set({ status: move.status })
        .where(eq(commissionEntries.id, current.id));
    if (move.clawback) {
        await tx.insert(commissionEntries).values({
            affiliateId: current.affiliateId,
            kind: "clawback",
            amount: -current.amount,
            currency: current.currency,
            paymentId: payment.id,
        });
    }
    event.set({
        "app.commission.id": current.id,
        "app.commission.status": move.status,
        "app.commission.kind": move.clawback ? "clawback" : "commission",
    });
}

async function accrue(tx: Tx, firm: FirmConfig, payment: Payment) {
    if (!firm.modules.affiliates) {
        return;
    }
    const [buyer] = await tx
        .select({
            referredById: user.referredById,
            referredAt: user.referredAt,
            disabledAt: affiliates.disabledAt,
        })
        .from(user)
        .innerJoin(affiliates, eq(affiliates.userId, user.referredById))
        .where(eq(user.id, payment.userId))
        .limit(1);
    if (
        !(buyer?.referredById && buyer.referredAt) ||
        buyer.disabledAt ||
        !inCommissionWindow(
            buyer.referredAt,
            payment.createdAt,
            firm.affiliates.windowMonths
        )
    ) {
        return;
    }
    const product = firm.products.find((p) => p.id === payment.productId);
    const rate = product?.affiliate?.rate ?? firm.affiliates.rate;
    const amount = commissionAmount(payment.amount, rate, payment.currency);
    if (amount <= 0) {
        return;
    }
    const [row] = await tx
        .insert(commissionEntries)
        .values({
            affiliateId: buyer.referredById,
            kind: "commission",
            status: "accrued",
            amount,
            currency: payment.currency,
            rate,
            paymentId: payment.id,
        })
        .returning({ id: commissionEntries.id });
    event.set({
        "app.affiliate.id": buyer.referredById,
        "app.commission.id": row?.id,
        "app.commission.status": "accrued",
        "app.commission.kind": "commission",
    });
}
