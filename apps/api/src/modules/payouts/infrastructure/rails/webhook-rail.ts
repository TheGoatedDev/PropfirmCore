import { toMinor } from "@propfirmcore/contracts/shared";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { Webhook } from "standardwebhooks";
import { z } from "zod";
import type {
    PayoutRailAdapter,
    RailOutcome,
    SendError,
} from "@/modules/payouts/domain/payout-rail.port.ts";
import { railTimeoutMs, sendErrorOf, unknownError } from "./http.ts";

/**
 * The firm's own payer service. We POST each send to `payout.webhookUrl`,
 * signed (Standard Webhooks, webhook-id = the attempt key so it can dedupe),
 * and GET `<url>/<key>` for status. It calls back with payout.sent or
 * payout.failed, signed with the same secret. It must answer the status GET
 * with 404 only when it never received that key.
 */
export const webhookSecretSchema = z.object({
    signingSecret: z
        .string()
        .startsWith("whsec_")
        .describe("Standard Webhooks secret, shared with the payer service."),
});

const trailingSlash = /\/$/u;

const callbackSchema = z.object({
    type: z.enum(["payout.sent", "payout.failed"]),
    key: z.string().min(3),
    ref: z.string().min(1).optional(),
});

const statusSchema = z.object({
    status: z.enum(["sent", "failed", "pending"]),
});

const sendReplySchema = z
    .object({ ref: z.string().min(1).optional() })
    .catch({});

function signed(
    secret: string,
    id: string,
    body: string
): Record<string, string> {
    const now = new Date();
    return {
        "content-type": "application/json",
        "webhook-id": id,
        "webhook-timestamp": String(Math.floor(now.getTime() / 1000)),
        "webhook-signature": new Webhook(secret).sign(id, now, body),
    };
}

function urlOf(firm: { payout: { webhookUrl?: string } }): string | null {
    return firm.payout.webhookUrl ?? null;
}

const fetchResult = (url: string, init: RequestInit) =>
    ResultAsync.fromPromise(
        fetch(url, { ...init, signal: AbortSignal.timeout(railTimeoutMs) }),
        unknownError
    );

export const webhookRail: PayoutRailAdapter = {
    id: "webhook",

    send(input) {
        const url = urlOf(input.firm);
        if (!url) {
            return errAsync({
                kind: "refused",
                detail: "payout.webhookUrl is not set",
            });
        }
        const body = JSON.stringify({
            type: "payout.send",
            key: input.key,
            payoutId: input.payoutId,
            attempt: input.attempt,
            amount: toMinor(input.amount, input.currency),
            currency: input.currency.toUpperCase(),
            destination: input.destination,
        });
        return fetchResult(url, {
            method: "POST",
            headers: signed(input.secret.signingSecret ?? "", input.key, body),
            body,
        }).andThen((res) =>
            res.ok
                ? ResultAsync.fromSafePromise(res.json().catch(() => ({}))).map(
                      (j) => ({
                          ref: sendReplySchema.parse(j).ref ?? null,
                      })
                  )
                : ResultAsync.fromSafePromise(sendErrorOf(res)).andThen((e) =>
                      errAsync<never, SendError>(e)
                  )
        );
    },

    status({ firm, key, secret }) {
        const url = urlOf(firm);
        if (!url) {
            return errAsync({
                kind: "unknown",
                detail: "payout.webhookUrl is not set",
            });
        }
        return fetchResult(
            `${url.replace(trailingSlash, "")}/${encodeURIComponent(key)}`,
            {
                method: "GET",
                headers: signed(secret.signingSecret ?? "", key, ""),
            }
        ).andThen((res): ResultAsync<RailOutcome | "pending", SendError> => {
            if (res.status === 404) {
                return okAsync("failed");
            }
            if (!res.ok) {
                return ResultAsync.fromSafePromise(sendErrorOf(res)).andThen(
                    (e) =>
                        errAsync({ kind: "unknown" as const, detail: e.detail })
                );
            }
            return ResultAsync.fromSafePromise(
                res.json().catch(() => null)
            ).andThen((j) => {
                const parsed = statusSchema.safeParse(j);
                return parsed.success
                    ? okAsync(parsed.data.status)
                    : errAsync({
                          kind: "unknown" as const,
                          detail: "status reply did not parse",
                      });
            });
        });
    },

    parseWebhook(headers, body, secret) {
        try {
            const raw = new Webhook(secret.signingSecret ?? "").verify(
                body,
                Object.fromEntries(headers)
            ) as unknown;
            const event = callbackSchema.safeParse(raw);
            if (!event.success) {
                return okAsync(null);
            }
            return okAsync({
                eventId: headers.get("webhook-id") ?? "",
                key: event.data.key,
                outcome:
                    event.data.type === "payout.sent"
                        ? ("sent" as const)
                        : ("failed" as const),
                ref: event.data.ref,
            });
        } catch {
            return errAsync("not_verified" as const);
        }
    },
};
