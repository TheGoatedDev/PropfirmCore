import { createHash, createSign, createVerify } from "node:crypto";
import type { DestinationDetails } from "@propfirmcore/contracts/payouts";
import { toMinor } from "@propfirmcore/contracts/shared";
import { event } from "@propfirmcore/telemetry";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { z } from "zod";
import type {
    PayoutRailAdapter,
    RailOutcome,
    RailQuote,
    SendError,
} from "@/modules/payouts/domain/payout-rail.port.ts";
import { railTimeoutMs, sendErrorOf, unknownError } from "./http.ts";

/**
 * Wise, paying from the firm's Wise balance: recipient, quote, transfer
 * (customerTransactionId from the attempt key), fund. Legacy v1/v3 paths.
 */
export const wiseSecretSchema = z.object({
    apiToken: z.string().min(10).describe("A Wise API token."),
    profileId: z.string().regex(/^\d+$/u).describe("The business profile id."),
    webhookPublicKey: z
        .string()
        .includes("BEGIN PUBLIC KEY")
        .describe("Wise's webhook signing key (PEM), sandbox or live."),
    scaPrivateKey: z
        .string()
        .includes("PRIVATE KEY")
        .optional()
        .describe(
            "PEM key whose public half is uploaded to Wise, to sign SCA challenges on funding."
        ),
    apiUrl: z
        .url()
        .optional()
        .describe(
            "Default https://api.wise.com. Sandbox: https://api.wise-sandbox.com."
        ),
});
type WiseSecret = z.infer<typeof wiseSecretSchema>;

/** Wise transfer states (data.current_state, GET /v1/transfers/{id}). */
export function wiseOutcome(state: string): RailOutcome | "pending" {
    if (state === "outgoing_payment_sent") {
        return "sent";
    }
    // Final no: never funded, or funded and returned.
    if (
        state === "cancelled" ||
        state === "funds_refunded" ||
        state === "charged_back"
    ) {
        return "failed";
    }
    return "pending";
}

/** Wise wants a UUID; derive a stable one from the attempt key. */
export function transactionIdOf(key: string): string {
    const h = createHash("sha256").update(`wise:${key}`).digest("hex");
    const v = "89ab"[Number.parseInt(h[16] ?? "0", 16) % 4];
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${v}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** The Wise recipient body for a destination, or why Wise cannot take it. */
export function recipientBody(
    d: DestinationDetails,
    profileId: string
): Record<string, unknown> | string {
    const base = {
        profile: Number(profileId),
        accountHolderName: d.holderName,
        ownedByCustomer: false,
    };
    switch (d.format) {
        case "iban":
            return {
                ...base,
                currency: d.currency,
                type: "iban",
                details: { legalType: "PRIVATE", iban: d.iban },
            };
        case "sortCode":
            return {
                ...base,
                currency: "GBP",
                type: "sort_code",
                details: {
                    legalType: "PRIVATE",
                    sortCode: d.sortCode,
                    accountNumber: d.accountNumber,
                },
            };
        case "ach":
            // shortcut: Wise needs the holder's address for USD; destinations have none. Add address fields when ACH via Wise is asked for.
            return "Wise needs the holder's address for USD accounts. Pay ACH payouts by hand.";
        default:
            return "Wise pays bank accounts only.";
    }
}

const trailingSlash = /\/$/u;
const accountSchema = z.object({ id: z.union([z.number(), z.string()]) });
const quoteSchema = z.object({
    id: z.string(),
    notices: z
        .array(z.object({ type: z.string(), text: z.string().optional() }))
        .optional(),
    paymentOptions: z.array(
        z.object({
            payIn: z.string(),
            payOut: z.string(),
            disabled: z.boolean().optional(),
            fee: z.object({ total: z.number() }),
            targetAmount: z.number(),
            targetCurrency: z.string().optional(),
        })
    ),
    targetCurrency: z.string(),
});
const transferSchema = z.object({
    id: z.union([z.number(), z.string()]),
    status: z.string().optional(),
});
const fundSchema = z.object({
    status: z.string(),
    errorCode: z.string().nullish(),
});
const webhookSchema = z.object({
    event_type: z.string(),
    data: z.object({
        resource: z.object({ id: z.union([z.number(), z.string()]) }),
        current_state: z.string(),
    }),
});

function apiOf(secret: WiseSecret) {
    const base = (secret.apiUrl ?? "https://api.wise.com").replace(
        trailingSlash,
        ""
    );
    const call = (
        method: string,
        path: string,
        body?: unknown,
        extra: Record<string, string> = {}
    ) =>
        ResultAsync.fromPromise(
            fetch(`${base}${path}`, {
                method,
                headers: {
                    authorization: `Bearer ${secret.apiToken}`,
                    "content-type": "application/json",
                    ...extra,
                },
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.timeout(railTimeoutMs),
            }),
            unknownError
        );
    /** JSON of a 2xx, parsed; refused or unknown otherwise. */
    const json = <T>(
        schema: z.ZodType<T>,
        method: string,
        path: string,
        body?: unknown
    ) =>
        call(method, path, body).andThen((res) =>
            res.ok
                ? ResultAsync.fromPromise(res.json(), unknownError).andThen(
                      (j) => {
                          const parsed = schema.safeParse(j);
                          return parsed.success
                              ? okAsync(parsed.data)
                              : errAsync<T, SendError>({
                                    kind: "unknown",
                                    detail: `Wise ${path}: reply did not parse`,
                                });
                      }
                  )
                : ResultAsync.fromSafePromise(sendErrorOf(res)).andThen((e) =>
                      errAsync<T, SendError>(e)
                  )
        );
    return { call, json };
}

const secretOf = (raw: Record<string, string>) => wiseSecretSchema.parse(raw);

function prepare(d: DestinationDetails, secret: WiseSecret) {
    const body = recipientBody(d, secret.profileId);
    if (typeof body === "string") {
        return errAsync<string, SendError>({ kind: "refused", detail: body });
    }
    return apiOf(secret)
        .json(accountSchema, "POST", "/v1/accounts", body)
        .map((a) => String(a.id));
}

function quote(
    secret: WiseSecret,
    input: {
        amount: number;
        currency: string;
        destination: DestinationDetails;
        recipient: string;
    }
) {
    const target =
        "currency" in input.destination
            ? input.destination.currency
            : input.currency;
    return apiOf(secret)
        .json(quoteSchema, "POST", `/v3/profiles/${secret.profileId}/quotes`, {
            sourceCurrency: input.currency.toUpperCase(),
            targetCurrency: target.toUpperCase(),
            // The fee comes out of the amount sent.
            sourceAmount: input.amount,
            targetAccount: Number(input.recipient),
            payOut: "BANK_TRANSFER",
            preferredPayIn: "BALANCE",
        })
        .andThen((q) => {
            const blocked = q.notices?.find((n) => n.type === "BLOCKED");
            const option = q.paymentOptions.find(
                (o) =>
                    o.payIn === "BALANCE" &&
                    o.payOut === "BANK_TRANSFER" &&
                    !o.disabled
            );
            if (blocked || !option) {
                return errAsync<never, SendError>({
                    kind: "refused",
                    detail:
                        blocked?.text ??
                        "Wise cannot pay this route from balance",
                });
            }
            const quoted: RailQuote = {
                currency: q.targetCurrency,
                fee: toMinor(option.fee.total, input.currency),
                received: toMinor(option.targetAmount, q.targetCurrency),
            };
            event.set({
                "app.payout.fee_minor": quoted.fee,
                "app.payout.target_currency": quoted.currency,
            });
            return okAsync({ id: q.id, quoted });
        });
}

/**
 * Fund from balance. A UK/EEA profile answers 403 with an x-2fa-approval
 * one-time token; we sign it with the SCA key and ask again.
 */
function fund(secret: WiseSecret, transferId: string) {
    const api = apiOf(secret);
    const path = `/v3/profiles/${secret.profileId}/transfers/${transferId}/payments`;
    const body = { type: "BALANCE" };
    return api.call("POST", path, body).andThen((res) => {
        const ott = res.headers.get("x-2fa-approval");
        if (res.status === 403 && ott && secret.scaPrivateKey) {
            const signature = createSign("SHA256")
                .update(ott)
                .sign(secret.scaPrivateKey, "base64");
            return api.call("POST", path, body, {
                "x-2fa-approval": ott,
                "x-signature": signature,
            });
        }
        return okAsync(res);
    });
}

function cancel(secret: WiseSecret, transferId: string) {
    return apiOf(secret)
        .call("PUT", `/v1/transfers/${transferId}/cancel`)
        .orElse(() => okAsync(null));
}

export const wiseRail: PayoutRailAdapter = {
    id: "wise",

    prepare: ({ destination, secret }) =>
        prepare(destination, secretOf(secret)),

    quote: (input) => {
        const secret = secretOf(input.secret);
        const recipient = input.destinationRef
            ? okAsync(input.destinationRef)
            : prepare(input.destination, secret);
        return recipient
            .andThen((r) =>
                quote(secret, {
                    amount: input.amount,
                    currency: input.currency,
                    destination: input.destination,
                    recipient: r,
                })
            )
            .map((q) => q.quoted);
    },

    send(input) {
        const secret = secretOf(input.secret);
        const prepared = !input.destinationRef;
        const recipient = input.destinationRef
            ? okAsync(input.destinationRef)
            : prepare(input.destination, secret);
        return recipient.andThen((r) =>
            quote(secret, {
                amount: input.amount,
                currency: input.currency,
                destination: input.destination,
                recipient: r,
            })
                .andThen((q) =>
                    apiOf(secret).json(
                        transferSchema,
                        "POST",
                        "/v1/transfers",
                        {
                            targetAccount: Number(r),
                            quoteUuid: q.id,
                            customerTransactionId: transactionIdOf(input.key),
                            details: { reference: "Payout" },
                        }
                    )
                )
                .andThen((t) => {
                    const id = String(t.id);
                    return fund(secret, id).andThen(
                        (res): ResultAsync<string, SendError> => {
                            if (!res.ok) {
                                return ResultAsync.fromSafePromise(
                                    sendErrorOf(res)
                                ).andThen((e) =>
                                    // A clear no: cancel so it cannot be funded later.
                                    e.kind === "refused"
                                        ? cancel(secret, id).andThen(() =>
                                              errAsync(e)
                                          )
                                        : errAsync(e)
                                );
                            }
                            return ResultAsync.fromPromise(
                                res.json(),
                                unknownError
                            ).andThen((j) => {
                                const f = fundSchema.safeParse(j);
                                if (f.success && f.data.status === "REJECTED") {
                                    return cancel(secret, id).andThen(() =>
                                        errAsync<string, SendError>({
                                            kind: "refused",
                                            detail: `Wise did not fund: ${f.data.errorCode ?? "rejected"}`,
                                        })
                                    );
                                }
                                return okAsync(id);
                            });
                        }
                    );
                })
                .map((ref) => ({
                    ref,
                    ...(prepared ? { destinationRef: r } : {}),
                }))
        );
    },

    status({ ref, secret }) {
        if (!ref) {
            // No transfer id stored: only an admin can match it in Wise.
            return okAsync("pending" as const);
        }
        return apiOf(secretOf(secret))
            .json(transferSchema, "GET", `/v1/transfers/${ref}`)
            .map((t) => wiseOutcome(t.status ?? ""));
    },

    parseWebhook(headers, body, raw) {
        const secret = secretOf(raw);
        const signature = headers.get("x-signature-sha256") ?? "";
        let verified = false;
        try {
            verified = createVerify("SHA256")
                .update(body)
                .verify(secret.webhookPublicKey, signature, "base64");
        } catch {
            verified = false;
        }
        if (!verified) {
            return errAsync("not_verified" as const);
        }
        const parsed = webhookSchema.safeParse(JSON.parse(body));
        if (
            !parsed.success ||
            parsed.data.event_type !== "transfers#state-change"
        ) {
            return okAsync(null);
        }
        const state = parsed.data.data.current_state;
        const outcome = wiseOutcome(state);
        if (outcome === "pending") {
            return okAsync(null);
        }
        const ref = String(parsed.data.data.resource.id);
        return okAsync({
            // Delivery ids change per retry; the state change does not.
            eventId: `wise:${ref}:${state}`,
            key: null,
            outcome,
            ref,
        });
    },
};
