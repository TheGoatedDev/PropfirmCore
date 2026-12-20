import { constants, createVerify, publicEncrypt } from "node:crypto";
import { event } from "@propfirmcore/telemetry";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { z } from "zod";
import type {
    PayoutRailAdapter,
    RailOutcome,
    SendError,
} from "@/modules/payouts/domain/payout-rail.port.ts";
import { parseAttemptKey } from "@/modules/payouts/domain/payout-rail.port.ts";
import {
    railTimeoutMs,
    sendErrorOf,
    stableUuid,
    unknownError,
} from "./http.ts";

/**
 * USDC from the firm's Circle developer-controlled wallet. The wallet's
 * chain is the payout chain; the token id is USDC on that chain.
 */
export const usdcSecretSchema = z.object({
    apiKey: z.string().min(10).describe("A Circle API key."),
    entitySecret: z
        .string()
        .regex(/^[0-9a-fA-F]{64}$/u)
        .describe("The 32-byte entity secret registered with Circle, hex."),
    walletId: z.uuid().describe("The developer-controlled wallet paying out."),
    tokenId: z
        .uuid()
        .describe("Circle's token id for USDC on the wallet's chain."),
    apiUrl: z.url().optional().describe("Default https://api.circle.com."),
});
type UsdcSecret = z.infer<typeof usdcSecretSchema>;

/** Circle transaction states (GET /v1/w3s/transactions/{id}, webhooks). */
export function circleOutcome(state: string): RailOutcome | "pending" {
    if (state === "COMPLETE") {
        return "sent";
    }
    if (state === "FAILED" || state === "DENIED" || state === "CANCELLED") {
        return "failed";
    }
    return "pending";
}

/** USDC is 1:1 with USD; Circle takes a decimal string in token units. */
export function usdcAmount(amount: number, currency: string): string | null {
    return currency.toUpperCase() === "USD" ? amount.toFixed(2) : null;
}

const trailingSlash = /\/$/u;
const dataSchema = <T extends z.ZodType>(inner: T) => z.object({ data: inner });
const transferReply = dataSchema(
    z.object({ id: z.string(), state: z.string() })
);
const txReply = dataSchema(
    z.object({
        transaction: z.object({
            id: z.string(),
            state: z.string(),
            txHash: z.string().nullish(),
        }),
    })
);
const keyReply = dataSchema(z.object({ publicKey: z.string() }));
const notificationSchema = z.object({
    notificationId: z.string().optional(),
    notificationType: z.string(),
    notification: z.object({
        id: z.string(),
        state: z.string(),
        refId: z.string().nullish(),
        txHash: z.string().nullish(),
    }),
});

function apiOf(secret: UsdcSecret) {
    const base = (secret.apiUrl ?? "https://api.circle.com").replace(
        trailingSlash,
        ""
    );
    return <T>(
        schema: z.ZodType<T>,
        method: string,
        path: string,
        body?: unknown
    ) =>
        ResultAsync.fromPromise(
            fetch(`${base}${path}`, {
                method,
                headers: {
                    authorization: `Bearer ${secret.apiKey}`,
                    "content-type": "application/json",
                },
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.timeout(railTimeoutMs),
            }),
            unknownError
        ).andThen((res) =>
            res.ok
                ? ResultAsync.fromPromise(res.json(), unknownError).andThen(
                      (j) => {
                          const parsed = schema.safeParse(j);
                          return parsed.success
                              ? okAsync(parsed.data)
                              : errAsync<T, SendError>({
                                    kind: "unknown",
                                    detail: `Circle ${path}: reply did not parse`,
                                });
                      }
                  )
                : ResultAsync.fromSafePromise(sendErrorOf(res)).andThen((e) =>
                      errAsync<T, SendError>(e)
                  )
        );
}

const secretOf = (raw: Record<string, string>) => usdcSecretSchema.parse(raw);

/** Circle refuses a reused ciphertext, so each request encrypts afresh. */
function ciphertext(secret: UsdcSecret) {
    return apiOf(secret)(
        keyReply,
        "GET",
        "/v1/w3s/config/entity/publicKey"
    ).map((r) =>
        publicEncrypt(
            {
                key: r.data.publicKey,
                padding: constants.RSA_PKCS1_OAEP_PADDING,
                oaepHash: "sha256",
            },
            Buffer.from(secret.entitySecret, "hex")
        ).toString("base64")
    );
}

// Notification signing keys by id; they do not change.
const notificationKeys = new Map<string, string>();

function notificationKey(secret: UsdcSecret, keyId: string) {
    const known = notificationKeys.get(keyId);
    if (known) {
        return okAsync(known);
    }
    return apiOf(secret)(
        keyReply,
        "GET",
        `/v2/notifications/publicKey/${encodeURIComponent(keyId)}`
    ).map((r) => {
        const pem = `-----BEGIN PUBLIC KEY-----\n${r.data.publicKey}\n-----END PUBLIC KEY-----\n`;
        notificationKeys.set(keyId, pem);
        return pem;
    });
}

export const usdcRail: PayoutRailAdapter = {
    id: "usdc",

    send(input) {
        if (input.destination.format !== "evm") {
            return errAsync({
                kind: "refused",
                detail: "USDC pays wallets only.",
            });
        }
        const amount = usdcAmount(input.amount, input.currency);
        if (!amount) {
            return errAsync({
                kind: "refused",
                detail: "USDC payouts need USD as the firm currency.",
            });
        }
        const secret = secretOf(input.secret);
        const { address } = input.destination;
        return ciphertext(secret)
            .andThen((entitySecretCiphertext) =>
                apiOf(secret)(
                    transferReply,
                    "POST",
                    "/v1/w3s/developer/transactions/transfer",
                    {
                        idempotencyKey: stableUuid(`circle:${input.key}`),
                        entitySecretCiphertext,
                        walletId: secret.walletId,
                        tokenId: secret.tokenId,
                        destinationAddress: address,
                        amounts: [amount],
                        feeLevel: "MEDIUM",
                        refId: input.key,
                    }
                )
            )
            .map((r) => ({ ref: r.data.id }));
    },

    status({ ref, secret }) {
        if (!ref) {
            return okAsync("pending" as const);
        }
        return apiOf(secretOf(secret))(
            txReply,
            "GET",
            `/v1/w3s/transactions/${encodeURIComponent(ref)}`
        ).map((r) => {
            if (r.data.transaction.txHash) {
                event.set({ "app.payout.tx_hash": r.data.transaction.txHash });
            }
            return circleOutcome(r.data.transaction.state);
        });
    },

    parseWebhook(headers, body, raw) {
        const secret = secretOf(raw);
        const keyId = headers.get("x-circle-key-id") ?? "";
        const signature = headers.get("x-circle-signature") ?? "";
        return notificationKey(secret, keyId)
            .mapErr(() => "not_verified" as const)
            .andThen((pem) => {
                let verified = false;
                try {
                    verified = createVerify("SHA256")
                        .update(body)
                        .verify(pem, signature, "base64");
                } catch {
                    verified = false;
                }
                if (!verified) {
                    return errAsync("not_verified" as const);
                }
                const parsed = notificationSchema.safeParse(JSON.parse(body));
                if (
                    !parsed.success ||
                    parsed.data.notificationType !== "transactions.outbound"
                ) {
                    return okAsync(null);
                }
                const n = parsed.data.notification;
                const outcome = circleOutcome(n.state);
                if (outcome === "pending") {
                    return okAsync(null);
                }
                if (n.txHash) {
                    event.set({ "app.payout.tx_hash": n.txHash });
                }
                const key =
                    n.refId && parseAttemptKey(n.refId) ? n.refId : null;
                return okAsync({
                    eventId: `circle:${n.id}:${n.state}`,
                    key,
                    outcome,
                    ref: n.id,
                });
            });
    },
};
