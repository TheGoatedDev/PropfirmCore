import { createId } from "@paralleldrive/cuid2";
import type {
    BridgeEvent,
    BridgePayload,
} from "@propfirmcore/contracts/brokers";
import { bridgeProvisionedSchema } from "@propfirmcore/contracts/brokers";
import { toMinor } from "@propfirmcore/contracts/shared";
import { applyPayout } from "@propfirmcore/domain";
import {
    injectLink,
    linkFrom,
    event as wideEvent,
    withEvent,
} from "@propfirmcore/telemetry";
import { Webhook } from "standardwebhooks";
import type { Bridge } from "@/modules/brokers/domain/bridge.port.ts";
import type { BridgeHealth } from "@/modules/brokers/infrastructure/credentials.ts";

const attempts = 3;
const timeoutMs = 5000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const retryable = (status: number) => status === 429 || status >= 500;

/** Where a webhook bridge delivers, and how it reports each outcome. */
export interface WebhookTarget {
    /** The Broker the endpoint belongs to. */
    brokerId: string;
    currency?: string;
    health?: BridgeHealth;
    /** Signing keys: the current one first, then a replaced one in overlap. */
    keys?: string[];
    url: string;
}

class DeliveryError extends Error {
    readonly retry: boolean;

    constructor(
        message: string,
        { retry, cause }: { retry: boolean; cause?: unknown }
    ) {
        super(message, { cause });
        this.retry = retry;
    }
}

/**
 * One Standard Webhooks delivery: signed with every key in `keys` (one
 * signature each, so a bridge rolling its key accepts either), retried with
 * backoff on a timeout, network error, 429 or 5xx. Every attempt carries the
 * same webhook-id, so the bridge can drop repeats, and is its own wide event
 * linked to the request. The last attempt's outcome goes to `health`.
 * shortcut: retries inside the request (the bridge answers synchronously:
 * provision returns a login, withdraw gates the debit). Move to a NATS job
 * per delivery if bridges become fire-and-forget.
 */
export async function deliver(
    target: WebhookTarget,
    payloadEvent: BridgeEvent,
    operationId?: string
): Promise<Response> {
    const id = `msg_${operationId ?? createId()}`;
    const signers = (target.keys ?? []).map(
        (k) => new Webhook(k, { format: "raw" })
    );
    const { links, fields } = linkFrom(injectLink());
    const started = Date.now();
    let last: unknown;
    for (let n = 1; n <= attempts; n += 1) {
        if (n > 1) {
            // biome-ignore lint/performance/noAwaitInLoops: retry backoff must wait between attempts
            await sleep(250 * 2 ** (n - 2));
        }
        // Tag the outcome: @hono/node-server swaps the global Response, so
        // `instanceof Response` is false for what fetch returns.
        const outcome = await withEvent(
            `webhook ${payloadEvent.type}`,
            {
                ...fields,
                "app.webhook.id": id,
                "app.webhook.event_type": payloadEvent.type,
                "app.webhook.endpoint_id": target.brokerId,
                "app.webhook.attempt": n,
                "app.webhook.age_ms": Date.now() - started,
                "app.broker.id": target.brokerId,
            },
            async () => {
                const now = new Date();
                const payload: BridgePayload = {
                    ...payloadEvent,
                    timestamp: now.toISOString(),
                };
                const body = JSON.stringify(payload);
                const headers: Record<string, string> = {
                    "content-type": "application/json",
                    "webhook-id": id,
                    "webhook-timestamp": String(
                        Math.floor(now.getTime() / 1000)
                    ),
                };
                if (signers.length) {
                    headers["webhook-signature"] = signers
                        .map((s) => s.sign(id, now, body))
                        .join(" ");
                }
                let res: Response;
                try {
                    res = await fetch(target.url, {
                        method: "POST",
                        headers,
                        body,
                        signal: AbortSignal.timeout(timeoutMs),
                    });
                } catch (err) {
                    wideEvent.set({ "app.webhook.will_retry": n < attempts });
                    throw new DeliveryError(
                        err instanceof Error ? err.message : String(err),
                        { retry: true, cause: err }
                    );
                }
                wideEvent.set({ "app.webhook.response_status": res.status });
                if (res.ok) {
                    wideEvent.set({ "app.webhook.will_retry": false });
                    return res;
                }
                const retry = retryable(res.status);
                wideEvent.set({
                    "app.webhook.will_retry": retry && n < attempts,
                });
                throw new DeliveryError(`bridge ${res.status}`, { retry });
            },
            links
        ).then(
            (res) => ({ ok: true as const, res }),
            (err: unknown) => ({ ok: false as const, err })
        );
        if (outcome.ok) {
            await report(target.health?.succeeded());
            return outcome.res;
        }
        last = outcome.err;
        if (outcome.err instanceof DeliveryError && !outcome.err.retry) {
            break;
        }
    }
    await report(target.health?.failed());
    throw last;
}

// Health bookkeeping never hides the bridge's own answer.
async function report(p: Promise<void> | undefined): Promise<void> {
    try {
        await p;
    } catch (err) {
        wideEvent.exception(err);
    }
}

export function createWebhookBridge(target: WebhookTarget): Bridge {
    const cur = (target.currency ?? "USD").toUpperCase();
    const minor = (n: number) => toMinor(n, cur);
    const send = (e: BridgeEvent, operationId?: string) =>
        deliver(target, e, operationId);
    return {
        async withdraw(account, amount, operationId) {
            await send(
                {
                    type: "account.withdrawn",
                    data: {
                        accountId: account.id,
                        amount: minor(amount),
                        currency: cur,
                    },
                },
                operationId
            );
            return applyPayout(account, amount);
        },
        async deposit(account, amount, operationId) {
            await send(
                {
                    type: "account.deposited",
                    data: {
                        accountId: account.id,
                        amount: minor(amount),
                        currency: cur,
                    },
                },
                operationId
            );
            return applyPayout(account, -amount);
        },
        async freeze(account) {
            await send({
                type: "account.frozen",
                data: { accountId: account.id },
            });
        },
        async unfreeze(account) {
            await send({
                type: "account.unfrozen",
                data: { accountId: account.id },
            });
        },
        async provision(account, balance) {
            const res = await send({
                type: "account.provisioned",
                data: {
                    accountId: account.id,
                    balance: minor(balance),
                    currency: cur,
                },
            });
            const parsed = bridgeProvisionedSchema.safeParse(
                await res.json().catch(() => null)
            );
            if (!parsed.success) {
                throw new Error("bridge bad provision");
            }
            return parsed.data;
        },
        async closePosition(account, positionId) {
            await send({
                type: "position.closed",
                data: { accountId: account.id, positionId },
            });
        },
    };
}

/** A bridge an Admin must re-enable: every call fails without a delivery. */
export function disabledBridge(brokerId: string): Bridge {
    const refuse = (): Promise<never> => {
        wideEvent.set({
            "app.broker.id": brokerId,
            "app.broker.bridge_disabled": true,
        });
        return Promise.reject(new Error("bridge disabled"));
    };
    return {
        withdraw: refuse,
        deposit: refuse,
        freeze: refuse,
        unfreeze: refuse,
        provision: refuse,
        closePosition: refuse,
    };
}
