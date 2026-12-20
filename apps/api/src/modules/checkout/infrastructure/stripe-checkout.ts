import { toMinor } from "@propfirmcore/contracts/shared";
import { event as wide } from "@propfirmcore/telemetry";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import Stripe from "stripe";
import type {
    CheckoutAdapter,
    NotVerified,
    ProviderEvent,
} from "@/modules/checkout/domain/checkout.port.ts";
import { checkoutSecrets } from "@/modules/checkout/infrastructure/checkout-credentials.ts";
import { log } from "@/shared/logger.ts";

/** Set once at boot (main.ts); tests point `apiUrl` at stripe-mock. */
export const stripeSettings: { apiUrl?: string; returnUrl: string } = {
    returnUrl: "http://localhost:5173",
};

/** Stripe Checkout expires a session after 30 min at the earliest; a minute of slack for clock skew. */
const sessionTtlSeconds = 31 * 60;

const clients = new Map<string, Stripe>();

export function stripeClient(secretKey: string): Stripe {
    const cacheKey = `${stripeSettings.apiUrl ?? ""} ${secretKey}`;
    let c = clients.get(cacheKey);
    if (!c) {
        const url = stripeSettings.apiUrl
            ? new URL(stripeSettings.apiUrl)
            : null;
        c = new Stripe(
            secretKey,
            url
                ? {
                      host: url.hostname,
                      port: url.port,
                      protocol: url.protocol === "http:" ? "http" : "https",
                  }
                : {}
        );
        clients.set(cacheKey, c);
    }
    return c;
}

function keys() {
    return checkoutSecrets.get("stripe");
}

const notVerified = (detail: string): NotVerified => ({
    code: "payment_not_verified",
    detail,
});

/** The trader URL, on the Brand's host when there is one (same scheme). */
export function returnUrl(paymentId: string, host?: string | null): string {
    const url = new URL("/checkout/return", stripeSettings.returnUrl);
    if (host) {
        url.host = host;
    }
    url.searchParams.set("payment", paymentId);
    return url.toString();
}

function idOf(ref: string | { id: string } | null | undefined) {
    return typeof ref === "string" ? ref : ref?.id;
}

/** Charges and disputes carry the PaymentIntent; its metadata names the payment. */
async function paymentIdOfIntent(
    stripe: Stripe,
    intent: string | { id: string } | null | undefined
): Promise<string | undefined> {
    const id = idOf(intent);
    if (!id) {
        return undefined;
    }
    const pi = await stripe.paymentIntents.retrieve(id);
    return pi.metadata?.paymentId;
}

/** Closed disputes: `warning_closed` was an inquiry that never became a dispute. */
const disputeOutcome: Partial<
    Record<Stripe.Dispute.Status, "dispute_won" | "dispute_lost">
> = {
    won: "dispute_won",
    warning_closed: "dispute_won",
    lost: "dispute_lost",
};

/** A verified Stripe event onto the payment lifecycle; `null` when it is not ours to act on. */
export async function toProviderEvent(
    stripe: Stripe,
    e: Stripe.Event
): Promise<ProviderEvent | null> {
    const of = (
        paymentId: string | null | undefined,
        type: ProviderEvent["type"]
    ) => (paymentId ? { eventId: e.id, paymentId, type } : null);
    switch (e.type) {
        case "checkout.session.completed": {
            const s = e.data.object;
            // Bank debits complete unpaid and settle later (async_payment_*).
            const paid =
                s.payment_status === "paid" ||
                s.payment_status === "no_payment_required";
            return paid ? of(s.metadata?.paymentId, "paid") : null;
        }
        case "checkout.session.async_payment_succeeded":
            return of(e.data.object.metadata?.paymentId, "paid");
        case "checkout.session.async_payment_failed":
            return of(e.data.object.metadata?.paymentId, "failed");
        case "checkout.session.expired":
            return of(e.data.object.metadata?.paymentId, "canceled");
        case "charge.refunded": {
            const ch = e.data.object;
            const paymentId =
                ch.metadata?.paymentId ??
                (await paymentIdOfIntent(stripe, ch.payment_intent));
            if (!ch.refunded) {
                // Full refunds only (ADR 0031): a partial one changes nothing here.
                log.warn(
                    { paymentId, eventId: e.id },
                    "partial Stripe refund ignored"
                );
                return null;
            }
            return of(paymentId, "refunded");
        }
        case "charge.dispute.created": {
            const d = e.data.object;
            return of(
                await paymentIdOfIntent(stripe, d.payment_intent),
                "disputed"
            );
        }
        case "charge.dispute.closed": {
            const d = e.data.object;
            const type = disputeOutcome[d.status];
            return type
                ? of(await paymentIdOfIntent(stripe, d.payment_intent), type)
                : null;
        }
        default:
            return null;
    }
}

/** Card payments through hosted Stripe Checkout (ADR 0031). */
export const stripeAdapter: CheckoutAdapter = {
    async create(req) {
        const k = keys();
        if (!k) {
            throw new Error("Stripe keys are not set");
        }
        const session = await stripeClient(
            k.secretKey
        ).checkout.sessions.create(
            {
                mode: "payment",
                client_reference_id: req.paymentId,
                metadata: { paymentId: req.paymentId },
                payment_intent_data: {
                    metadata: { paymentId: req.paymentId },
                },
                line_items: [
                    {
                        quantity: 1,
                        price_data: {
                            currency: req.currency.toLowerCase(),
                            unit_amount: toMinor(req.amount, req.currency),
                            product_data: { name: req.productName },
                        },
                    },
                ],
                expires_at: Math.floor(Date.now() / 1000) + sessionTtlSeconds,
                success_url: returnUrl(req.paymentId, req.returnHost),
                cancel_url: returnUrl(req.paymentId, req.returnHost),
            },
            { idempotencyKey: `checkout-${req.paymentId}` }
        );
        return {
            paymentId: req.paymentId,
            providerRef: session.id,
            redirectUrl: session.url,
        };
    },

    parseWebhook(headers, body) {
        const k = keys();
        const signature = headers.get("stripe-signature");
        if (!(k && signature)) {
            return errAsync(notVerified("missing Stripe signature or keys"));
        }
        const stripe = stripeClient(k.secretKey);
        return ResultAsync.fromPromise(
            stripe.webhooks.constructEventAsync(
                body,
                signature,
                k.webhookSecret
            ),
            () => notVerified("Stripe signature did not verify")
        ).andThen((e) => {
            wide.set({ "app.payment.event_id": e.id });
            return ResultAsync.fromPromise(toProviderEvent(stripe, e), () =>
                notVerified("Stripe lookup failed")
            );
        });
    },

    verify({ paymentId, providerRef }) {
        const k = keys();
        if (!(k && providerRef)) {
            return errAsync(notVerified("no Stripe session for this payment"));
        }
        return ResultAsync.fromPromise(
            stripeClient(k.secretKey).checkout.sessions.retrieve(providerRef),
            () => notVerified("Stripe lookup failed")
        ).andThen((s) => {
            const paid =
                s.payment_status === "paid" ||
                s.payment_status === "no_payment_required";
            return paid && s.metadata?.paymentId === paymentId
                ? okAsync({ paymentId })
                : errAsync(notVerified("Stripe has not been paid"));
        });
    },

    refund({ paymentId, providerRef }) {
        const k = keys();
        if (!(k && providerRef)) {
            return errAsync("refund_failed" as const);
        }
        const stripe = stripeClient(k.secretKey);
        return ResultAsync.fromPromise(
            (async () => {
                const s = await stripe.checkout.sessions.retrieve(providerRef);
                const intent = idOf(s.payment_intent);
                if (!intent) {
                    throw new Error("session has no payment");
                }
                await stripe.refunds.create(
                    { payment_intent: intent },
                    { idempotencyKey: `refund-${paymentId}` }
                );
                // charge.refunded confirms it and fails the account.
                return "requested" as const;
            })(),
            (cause) => {
                log.warn({ paymentId, err: cause }, "Stripe refund failed");
                return "refund_failed" as const;
            }
        );
    },
};
