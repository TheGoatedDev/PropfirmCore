import { createHash, randomBytes } from "node:crypto";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type {
    DestinationDetails,
    DestinationOut,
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

/** Brand for emails: the firm's, with a relative logo made absolute. */
export function emailBrand(firm: FirmConfig, traderUrl: string): EmailBrand {
    const logo = firm.brand.logoUrl;
    return {
        firmName: firm.name,
        color: firm.brand.color,
        logoUrl: logo ? new URL(logo, traderUrl).toString() : undefined,
        supportEmail: firm.brand.supportEmail,
    };
}

export function makeDestinations({
    db,
    firm,
    mailer,
    dataKey,
    traderUrl,
}: Pick<Infra, "db" | "firm" | "mailer" | "dataKey" | "traderUrl">) {
    return {
        async create(
            trader: { id: string; name: string; email: string },
            details: DestinationDetails
        ) {
            if (!(mailer.enabled && dataKey)) {
                return err("destinations_unavailable" as const);
            }
            const token = randomBytes(32).toString("base64url");
            const row = await insertDestination(db, {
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
                brand: emailBrand(firm, traderUrl),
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
