import { createHash, randomBytes } from "node:crypto";
import type { FirmBrand } from "@propfirmcore/contracts/brand";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type {
    DestinationDetails,
    DestinationOut,
    DestinationQuote,
    DestinationStatus,
} from "@propfirmcore/contracts/payouts";
import { maskDestination } from "@propfirmcore/contracts/payouts";
import type { EmailBrand } from "@propfirmcore/emails";
import { renderEmail } from "@propfirmcore/emails";
import { event } from "@propfirmcore/telemetry";
import { err, ok } from "neverthrow";
import type { Infra } from "@/container.ts";
import type { DestinationRow } from "@/modules/payouts/infrastructure/destinations.repo.ts";
import {
    byTokenHash,
    deleteDestination,
    getOwnDestination,
    insertDestination,
    listDestinations,
    updateDestination,
} from "@/modules/payouts/infrastructure/destinations.repo.ts";
import { railSecret } from "@/modules/payouts/infrastructure/rail-credentials.ts";
import {
    adapterOf,
    railFor,
} from "@/modules/payouts/infrastructure/rails/index.ts";

const tokenTtlMs = 24 * 60 * 60 * 1000;
export const defaultHoldHours = 24;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function holdHoursOf(firm: FirmConfig): number {
    return firm.payout.destinationHoldHours ?? defaultHoldHours;
}

export function statusOf(row: DestinationRow, now: Date): DestinationStatus {
    if (!row.confirmedAt) {
        return "unconfirmed";
    }
    return row.usableAt && row.usableAt > now ? "held" : "usable";
}

export function destinationOut(
    row: DestinationRow,
    now = new Date()
): DestinationOut {
    return {
        id: row.id,
        kind: row.kind,
        format: row.format as DestinationOut["format"],
        holderName: row.holderName,
        label: row.label,
        status: statusOf(row, now),
        usableAt: row.usableAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
    };
}

/** Brand for emails: the request's Brand, with a relative logo made absolute. */
export function emailBrand(brand: FirmBrand, traderUrl: string): EmailBrand {
    const logo = brand.logoUrl;
    return {
        firmName: brand.name,
        color: brand.color,
        logoUrl: logo ? new URL(logo, traderUrl).toString() : undefined,
        supportEmail: brand.supportEmail,
    };
}

export function makeDestinations({
    brand,
    db,
    firm,
    mailer,
    dataKey,
    traderUrl,
}: Pick<Infra, "brand" | "db" | "firm" | "mailer" | "dataKey" | "traderUrl">) {
    return {
        async create(
            trader: { id: string; name: string; email: string },
            details: DestinationDetails
        ) {
            if (!(mailer.enabled && dataKey)) {
                return err("destinations_unavailable" as const);
            }
            // A rail that registers accounts (Wise) checks this one now, so a
            // bad account fails here rather than at pay time.
            const rail = railFor(firm, details.kind);
            const adapter = rail ? adapterOf(rail) : undefined;
            const secret = adapter?.prepare
                ? await railSecret(db, dataKey, adapter.id)
                : null;
            let providerRef: string | null = null;
            if (adapter?.prepare && secret) {
                const prepared = await adapter.prepare({
                    destination: details,
                    secret,
                });
                if (prepared.isErr() && prepared.error.kind === "refused") {
                    return err({
                        code: "destination_refused" as const,
                        detail: `The payout rail did not accept this account: ${prepared.error.detail}`,
                    });
                }
                // Unknown: send registers it later.
                providerRef = prepared.unwrapOr(null);
            }
            const token = randomBytes(32).toString("base64url");
            const row = await insertDestination(db, {
                providerRef,
                userId: trader.id,
                kind: details.kind,
                format: details.format,
                holderName: details.holderName,
                label: maskDestination(details),
                details: dataKey.encrypt(JSON.stringify(details)),
                confirmTokenHash: sha256(token),
                confirmExpiresAt: new Date(Date.now() + tokenTtlMs),
            });
            event.set({
                "app.payout_destination.id": row.id,
                "app.payout_destination.kind": row.kind,
            });
            const confirmUrl = new URL(
                "/payout-destinations/confirm",
                traderUrl
            );
            confirmUrl.searchParams.set("token", token);
            const mail = await renderEmail("confirmDestination", {
                brand: emailBrand(brand, traderUrl),
                confirmUrl: confirmUrl.toString(),
                destination: row.label,
                holdHours: holdHoursOf(firm),
                traderName: trader.name,
            });
            try {
                await mailer.send(trader.email, mail);
            } catch {
                // No email means no way to confirm: do not keep the row.
                await deleteDestination(db, row.id);
                return err("mail_failed" as const);
            }
            return ok(destinationOut(row));
        },

        async list(userId: string) {
            const rows = await listDestinations(db, userId);
            const now = new Date();
            return rows.map((r) => destinationOut(r, now));
        },

        async confirm(token: string) {
            const row = await byTokenHash(db, sha256(token));
            const now = new Date();
            if (!(row?.confirmExpiresAt && row.confirmExpiresAt > now)) {
                return err("invalid_token" as const);
            }
            const next = await updateDestination(db, row.id, {
                confirmedAt: now,
                usableAt: new Date(
                    now.getTime() + holdHoursOf(firm) * 3_600_000
                ),
                confirmTokenHash: null,
                confirmExpiresAt: null,
            });
            event.set({
                "app.payout_destination.id": row.id,
                "app.payout_destination.kind": row.kind,
            });
            return ok(destinationOut(next, now));
        },

        /** The rail's fee and what arrives, for an amount in major units. */
        async quote(userId: string, id: string, amount: number) {
            const row = await getOwnDestination(db, userId, id);
            if (!(row && dataKey)) {
                return err("not_found" as const);
            }
            const none: DestinationQuote = {
                fee: null,
                received: null,
                currency: null,
            };
            const rail = railFor(firm, row.kind);
            const adapter = rail ? adapterOf(rail) : undefined;
            const secret = adapter?.quote
                ? await railSecret(db, dataKey, adapter.id)
                : null;
            if (!(adapter?.quote && secret)) {
                return ok(none);
            }
            const destination = JSON.parse(
                dataKey.decrypt(row.details)
            ) as DestinationDetails;
            let ref = row.providerRef;
            if (!ref && adapter.prepare) {
                const prepared = await adapter.prepare({ destination, secret });
                if (prepared.isErr()) {
                    return err({
                        code: "destination_refused" as const,
                        detail: `The payout rail did not accept this account: ${prepared.error.detail}`,
                    });
                }
                ref = prepared.value;
                await updateDestination(db, row.id, { providerRef: ref });
            }
            const quoted = await adapter.quote({
                firm,
                amount,
                currency: firm.checkout.currency,
                destination,
                destinationRef: ref,
                secret,
            });
            if (quoted.isErr()) {
                return err({
                    code: "rail_refused" as const,
                    detail: `The rail could not quote this payout: ${quoted.error.detail}`,
                });
            }
            return ok<DestinationQuote>(quoted.value);
        },

        async remove(userId: string, id: string) {
            event.set({ "app.payout_destination.id": id });
            const row = await getOwnDestination(db, userId, id);
            if (!row) {
                return err("not_found" as const);
            }
            await updateDestination(db, id, { removedAt: new Date() });
            return ok(undefined);
        },
    };
}

export type Destinations = ReturnType<typeof makeDestinations>;
