import { createId } from "@paralleldrive/cuid2";
import {
    type BridgeEvent,
    type BridgePayload,
    bridgeProvisionedSchema,
} from "@propfirmcore/contracts/brokers";
import { toMinor } from "@propfirmcore/contracts/shared";
import { applyPayout } from "@propfirmcore/domain";
import { Webhook } from "standardwebhooks";
import type { Bridge } from "./bridge.port.ts";

const attempts = 3;
const timeoutMs = 5_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const retryable = (status: number) => status === 429 || status >= 500;

/**
 * One Standard Webhooks delivery: signed with the Bridge key (raw secret),
 * retried with backoff on a timeout, network error, 429 or 5xx. Every
 * attempt carries the same webhook-id, so the bridge can drop repeats.
 * shortcut: retries inside the request (the bridge answers synchronously:
 * provision returns a login, withdraw gates the debit). Move to a NATS job
 * per delivery if bridges become fire-and-forget.
 */
export async function deliver(
    url: string,
    key: string | undefined,
    event: BridgeEvent,
): Promise<Response> {
    const id = `msg_${createId()}`;
    const signer = key ? new Webhook(key, { format: "raw" }) : undefined;
    let last: unknown;
    for (let n = 0; n < attempts; n++) {
        if (n > 0) await sleep(250 * 2 ** (n - 1));
        const now = new Date();
        const payload: BridgePayload = {
            ...event,
            timestamp: now.toISOString(),
        };
        const body = JSON.stringify(payload);
        const headers: Record<string, string> = {
            "content-type": "application/json",
            "webhook-id": id,
            "webhook-timestamp": String(Math.floor(now.getTime() / 1000)),
        };
        if (signer) headers["webhook-signature"] = signer.sign(id, now, body);
        try {
            const res = await fetch(url, {
                method: "POST",
                headers,
                body,
                signal: AbortSignal.timeout(timeoutMs),
            });
            if (res.ok) return res;
            last = new Error(`bridge ${res.status}`);
            if (!retryable(res.status)) break;
        } catch (err) {
            last = err;
        }
    }
    throw last;
}

export function createWebhookBridge(
    url: string,
    key?: string,
    currency = "USD",
): Bridge {
    const cur = currency.toUpperCase();
    const minor = (n: number) => toMinor(n, cur);
    return {
        async withdraw(account, amount) {
            await deliver(url, key, {
                type: "account.withdraw",
                data: {
                    accountId: account.id,
                    amount: minor(amount),
                    currency: cur,
                },
            });
            return applyPayout(account, amount);
        },
        async deposit(account, amount) {
            await deliver(url, key, {
                type: "account.deposit",
                data: {
                    accountId: account.id,
                    amount: minor(amount),
                    currency: cur,
                },
            });
            return applyPayout(account, -amount);
        },
        async freeze(account) {
            await deliver(url, key, {
                type: "account.freeze",
                data: { accountId: account.id },
            });
        },
        async unfreeze(account) {
            await deliver(url, key, {
                type: "account.unfreeze",
                data: { accountId: account.id },
            });
        },
        async provision(account, balance) {
            const res = await deliver(url, key, {
                type: "account.provision",
                data: {
                    accountId: account.id,
                    balance: minor(balance),
                    currency: cur,
                },
            });
            const parsed = bridgeProvisionedSchema.safeParse(
                await res.json().catch(() => null),
            );
            if (!parsed.success) throw new Error("bridge bad provision");
            return parsed.data;
        },
        async closePosition(account, positionId) {
            await deliver(url, key, {
                type: "position.close",
                data: { accountId: account.id, positionId },
            });
        },
    };
}
