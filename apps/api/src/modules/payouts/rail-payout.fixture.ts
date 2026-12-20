import { createId } from "@paralleldrive/cuid2";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { DestinationDetails } from "@propfirmcore/contracts/payouts";
import { maskDestination } from "@propfirmcore/contracts/payouts";
import type { Db } from "@propfirmcore/db";
import {
    payoutDestinationCopies,
    payoutDestinations,
    payouts,
    tradingAccounts,
    tradingAccountToRow,
    user,
} from "@propfirmcore/db";
import { openTradingAccount } from "@propfirmcore/domain";
import type { DataKey } from "@/shared/data-key.ts";

/** The int tests' DATA_ENCRYPTION_KEY, same as the API under test. */
export const TEST_DATA_KEY = "dGVzdC1rZXktZm9yLXByb3BmaXJtY29yZS10ZXN0cyE=";

/**
 * A pending payout to a confirmed IBAN, on a funded loopback account with
 * 10 × amount of profit, written straight to the DB. Skips checkout, ingest
 * and the destination email so rail tests start where pay starts.
 */
export async function seedPendingPayout(
    db: Db,
    dataKey: DataKey,
    firm: FirmConfig,
    amount: number,
    to: DestinationDetails = {
        kind: "bank",
        format: "iban",
        holderName: "Rail",
        currency: "EUR",
        iban: "DE89370400440532013000",
    }
) {
    const product = firm.products.find((p) => p.id === "50k");
    if (!product) {
        throw new Error("no 50k product");
    }
    const userId = createId();
    await db
        .insert(user)
        .values({ id: userId, name: "Rail", email: `${userId}@example.com` });
    const opened = openTradingAccount(
        createId(),
        product,
        firm.dailyClose,
        new Date().toISOString(),
        userId,
        "loopback"
    );
    const account = {
        ...opened,
        phaseIndex: product.phases.findIndex((p) => p.kind === "funded"),
        equity: opened.startBalance + 10 * amount,
        balance: opened.startBalance + 10 * amount,
    };
    await db.insert(tradingAccounts).values(tradingAccountToRow(account));
    const destination = {
        kind: to.kind,
        format: to.format,
        holderName: to.holderName,
        label: maskDestination(to),
        details: dataKey.encrypt(JSON.stringify(to)),
    };
    const [dest] = await db
        .insert(payoutDestinations)
        .values({
            ...destination,
            userId,
            confirmedAt: new Date(),
            usableAt: new Date(),
        })
        .returning({ id: payoutDestinations.id });
    const id = createId();
    await db.insert(payouts).values({
        id,
        userId,
        tradingAccountId: account.id,
        amount,
        currency: "USD",
        status: "pending",
    });
    await db.insert(payoutDestinationCopies).values({
        ...destination,
        payoutId: id,
        destinationId: dest?.id ?? "",
    });
    return { id, accountId: account.id, start: account.equity };
}
