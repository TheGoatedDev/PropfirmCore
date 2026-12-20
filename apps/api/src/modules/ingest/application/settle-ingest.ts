import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Fill, Snapshot } from "@propfirmcore/contracts/ingest";
import type { TradingAccount } from "@propfirmcore/contracts/trading-accounts";
import type { Db, Tx } from "@propfirmcore/db";
import {
    fills,
    fillToRow,
    payouts,
    ruleBreaches,
    snapshots,
    tradingAccountFromRow,
    tradingAccounts,
    tradingAccountToRow,
} from "@propfirmcore/db";
import type {
    ExistingBreach,
    RuleBreach,
    SettleClose,
} from "@propfirmcore/domain";
import { applyFills, applySnapshot, fillsFrozen } from "@propfirmcore/domain";
import { businessSpan, event } from "@propfirmcore/telemetry";
import { and, eq, inArray } from "drizzle-orm";
import type { Result } from "neverthrow";
import { err, ok, ResultAsync } from "neverthrow";
import type { BridgeOf } from "@/modules/brokers/index.ts";
import { kycBlocksFundedEntry, kycVerifiedOf } from "@/modules/kyc/index.ts";
import { enqueueCloses, sendPendingCloses } from "./pending-closes.ts";

async function loadExisting(
    tx: Tx,
    accountId: string,
    phaseIndex: number
): Promise<ExistingBreach[]> {
    const rows = await tx
        .select()
        .from(ruleBreaches)
        .where(
            and(
                eq(ruleBreaches.tradingAccountId, accountId),
                eq(ruleBreaches.phaseIndex, phaseIndex)
            )
        );
    return rows.map((r) => ({
        ruleId: r.ruleId,
        subjectId: r.subjectId,
        severity: r.severity,
    }));
}

async function persistBreaches(
    tx: Tx,
    accountId: string,
    phaseIndex: number,
    ts: string,
    breaches: RuleBreach[]
): Promise<void> {
    if (breaches.length === 0) {
        return;
    }
    await tx
        .insert(ruleBreaches)
        .values(
            breaches.map((b) => ({
                tradingAccountId: accountId,
                phaseIndex,
                ruleId: b.ruleId,
                severity: b.severity,
                subjectId: b.subjectId,
                positionId: b.positionId ?? null,
                ts,
            }))
        )
        .onConflictDoNothing();
}

function productOrNull(firm: FirmConfig, productId: string) {
    return firm.products.find((p) => p.id === productId);
}

function recordSettle(
    account: TradingAccount,
    next: TradingAccount,
    settled: { breaches: RuleBreach[]; closes: SettleClose[] }
) {
    event.set({
        "app.trading_account.status": next.status,
        "app.trading_account.phase_index": next.phaseIndex,
        "app.trading_account.status_changed":
            next.status !== account.status ||
            next.phaseIndex !== account.phaseIndex,
        "app.trading_account.breach_count": settled.breaches.length,
        "app.trading_account.close_count": settled.closes.length,
    });
}

interface Settled {
    account: TradingAccount;
    closes: SettleClose[];
}

export function ingestSnapshot(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    id: string,
    body: Snapshot
): ResultAsync<TradingAccount, "not_found" | "unknown_product"> {
    event.set({ "app.trading_account.id": id });
    return new ResultAsync(
        businessSpan("settle snapshot", () =>
            settleSnapshot(db, firm, bridgeOf, id, body)
        )
    );
}

async function settleSnapshot(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    id: string,
    body: Snapshot
): Promise<Result<TradingAccount, "not_found" | "unknown_product">> {
    const out = await db.transaction(
        async (
            tx
        ): Promise<Result<Settled, "not_found" | "unknown_product">> => {
            const rows = await tx
                .select()
                .from(tradingAccounts)
                .where(eq(tradingAccounts.id, id))
                .for("update")
                .limit(1);
            const [row] = rows;
            if (!row) {
                return err("not_found" as const);
            }
            const account = tradingAccountFromRow(row);
            const seen = await tx
                .select({ id: snapshots.externalId })
                .from(snapshots)
                .where(eq(snapshots.externalId, body.externalId))
                .limit(1);
            if (seen[0]) {
                event.set({ "app.ingest.duplicate": true });
                return ok({ account, closes: [] });
            }
            // A redelivery can arrive after a newer snapshot; it would roll the book back.
            const at = new Date(body.ts);
            if (row.lastSnapshotAt && at < row.lastSnapshotAt) {
                event.set({
                    "app.ingest.stale": true,
                    "app.ingest.stale_by_ms":
                        row.lastSnapshotAt.getTime() - at.getTime(),
                });
                return ok({ account, closes: [] });
            }
            const product = productOrNull(firm, account.productId);
            if (!product) {
                return err("unknown_product" as const);
            }
            const existing = await loadExisting(tx, id, account.phaseIndex);
            const mayAdvance = !kycBlocksFundedEntry(
                firm,
                await kycVerifiedOf(tx, account.userId)
            );
            const settled = applySnapshot(
                account,
                body,
                product,
                firm.dailyClose,
                existing,
                mayAdvance
            );
            await tx.insert(snapshots).values({
                externalId: body.externalId,
                tradingAccountId: id,
                equity: body.equity,
                balance: body.balance,
                ts: body.ts,
                positions: body.positions,
            });
            await tx
                .update(tradingAccounts)
                .set({
                    ...tradingAccountToRow(settled.account),
                    lastSnapshotAt: at,
                })
                .where(eq(tradingAccounts.id, id));
            await persistBreaches(
                tx,
                id,
                account.phaseIndex,
                body.ts,
                settled.breaches
            );
            await enqueueCloses(tx, bridgeOf, settled.account, settled.closes);
            recordSettle(account, settled.account, settled);
            return ok({ account: settled.account, closes: settled.closes });
        }
    );
    if (out.isErr()) {
        return err(out.error);
    }
    await sendPendingCloses(db, bridgeOf, out.value.account);
    return ok(out.value.account);
}

export function ingestFills(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    id: string,
    incoming: Fill[]
): ResultAsync<TradingAccount, "not_found" | "unknown_product" | "frozen"> {
    event.set({
        "app.trading_account.id": id,
        "app.ingest.fill_count": incoming.length,
    });
    return new ResultAsync(
        businessSpan("settle fills", () =>
            settleFills(db, firm, bridgeOf, id, incoming)
        )
    );
}

async function settleFills(
    db: Db,
    firm: FirmConfig,
    bridgeOf: BridgeOf,
    id: string,
    incoming: Fill[]
): Promise<Result<TradingAccount, "not_found" | "unknown_product" | "frozen">> {
    const out = await db.transaction(
        async (
            tx
        ): Promise<
            Result<Settled, "not_found" | "unknown_product" | "frozen">
        > => {
            const rows = await tx
                .select()
                .from(tradingAccounts)
                .where(eq(tradingAccounts.id, id))
                .for("update")
                .limit(1);
            const [row] = rows;
            if (!row) {
                return err("not_found" as const);
            }
            const account = tradingAccountFromRow(row);
            const ids = incoming.map((f) => f.externalId);
            const seenRows = await tx
                .select({ id: fills.externalId })
                .from(fills)
                .where(inArray(fills.externalId, ids));
            const seen = new Set(seenRows.map((r) => r.id));
            const newFills = incoming.filter((f) => !seen.has(f.externalId));
            const lastFill = newFills.at(-1);
            if (!lastFill) {
                event.set({ "app.ingest.duplicate": true });
                return ok({ account, closes: [] });
            }
            const product = productOrNull(firm, account.productId);
            if (!product) {
                return err("unknown_product" as const);
            }
            const open = await tx
                .select()
                .from(payouts)
                .where(eq(payouts.tradingAccountId, id));
            if (fillsFrozen(product.payout?.mode, open)) {
                return err("frozen" as const);
            }
            const prior = await loadExisting(tx, id, account.phaseIndex);
            const mayAdvance = !kycBlocksFundedEntry(
                firm,
                await kycVerifiedOf(tx, account.userId)
            );
            const settled = applyFills(
                account,
                newFills,
                product,
                firm.dailyClose,
                lastFill.ts,
                prior,
                mayAdvance
            );
            await tx
                .insert(fills)
                .values(newFills.map((f) => fillToRow(id, f)));
            await tx
                .update(tradingAccounts)
                .set(tradingAccountToRow(settled.account))
                .where(eq(tradingAccounts.id, id));
            await persistBreaches(
                tx,
                id,
                account.phaseIndex,
                lastFill.ts,
                settled.breaches
            );
            await enqueueCloses(tx, bridgeOf, settled.account, settled.closes);
            recordSettle(account, settled.account, settled);
            return ok({ account: settled.account, closes: settled.closes });
        }
    );
    if (out.isErr()) {
        return err(out.error);
    }
    await sendPendingCloses(db, bridgeOf, out.value.account);
    return ok(out.value.account);
}
