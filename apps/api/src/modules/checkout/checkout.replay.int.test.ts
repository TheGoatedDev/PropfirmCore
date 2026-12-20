// Replays every Quint ITF trace of packages/specs/checkout.qnt against the real
// checkout service on Postgres. Turbo runs `^traces` first, so the files match
// the current spec. The test plays the provider (a "spec" adapter) and the
// trader; the service plays itself.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { paymentEvents, tradingAccounts } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { errAsync, okAsync } from "neverthrow";
import { afterAll, describe, expect, test as it } from "vitest";
import { markCommissionPaid } from "@/modules/affiliates/index.ts";
import { makeCheckout } from "@/modules/checkout/application/checkout.service.ts";
import { lifecycleFixture } from "@/modules/checkout/application/lifecycle.fixture.ts";
import type { PaymentEventType } from "@/modules/checkout/domain/payment-lifecycle.ts";
import { checkoutAdapters } from "@/modules/checkout/infrastructure/checkout-adapters.ts";

const TRACES = join(process.cwd(), "../../packages/specs/traces");

// ITF encodes ints as {"#bigint": "1"} and sets as {"#set": [...]}.
type Itf = { "#bigint": string } | { "#set": Itf[] } | Record<string, unknown>;
const int = (v: Itf) => Number((v as { "#bigint": string })["#bigint"]);
const ints = (v: Itf) =>
    (v as { "#set": Itf[] })["#set"].map(int).sort((a, b) => a - b);
// Variables carry the module path (`fixed::checkout::status`); drop it.
const vars = (s: Record<string, Itf>) =>
    Object.fromEntries(
        Object.entries(s).map(([k, v]) => [k.split("::").at(-1), v])
    );

// Same ids as EVENT_TYPE in checkout.qnt.
const EVENT_TYPE: Record<number, PaymentEventType> = {
    1: "paid",
    2: "failed",
    3: "canceled",
    4: "refunded",
    5: "disputed",
    6: "dispute_won",
    7: "dispute_lost",
};

const f = lifecycleFixture();
// Every traced Payment is from a Referred User inside the window.
const firm = {
    ...f.firm,
    modules: { ...f.firm.modules, affiliates: true },
};
const checkout = makeCheckout({
    db: f.db,
    firm,
    bridgeOf: f.bridgeOf,
    brand: firm.brands[0],
    host: null,
});
const product = f.firm.products.find((p) => p.id === "50k");
const fundedPhase = product?.phases.findIndex((p) => p.kind === "funded") ?? -1;

// The provider: holds the money once the customer pays; refunds asynchronously.
const providerPaid = new Set<string>();
checkoutAdapters.spec = {
    create: () => {
        throw new Error("not used by the replay");
    },
    parseWebhook: (_headers, body) => okAsync(JSON.parse(body)),
    refund: () => okAsync("requested" as const),
    verify: ({ paymentId }) =>
        providerPaid.has(paymentId)
            ? okAsync({ paymentId })
            : errAsync({ code: "payment_not_verified", detail: "unpaid" }),
};

afterAll(async () => {
    Reflect.deleteProperty(checkoutAdapters, "spec");
    await f.close();
});

const files = readdirSync(TRACES).filter(
    (file) => file.startsWith("checkout_") && file.endsWith(".itf.json")
);

async function seenIds(paymentId: string) {
    const rows = await f.db
        .select({ eventId: paymentEvents.eventId })
        .from(paymentEvents)
        .where(eq(paymentEvents.paymentId, paymentId));
    return rows
        .map((r) => Number(r.eventId.split(":").at(-1)))
        .sort((a, b) => a - b);
}

describe("checkout spec conformance", () => {
    it("traces exist", () => expect(files.length).toBeGreaterThan(0));

    it.each(files)("%s", async (file) => {
        const { states } = JSON.parse(readFileSync(join(TRACES, file), "utf8"));
        const { id, affiliateId = "" } = await f.payment("spec", "pending", {
            referred: true,
        });
        let unit = 0; // the Commission amount; the spec counts in units of it

        for (const raw of states.slice(1)) {
            const s = vars(raw);
            const action = s.actionTaken as unknown as string;
            const picks = s.nondetPicks as Record<string, { value: Itf }>;

            switch (action) {
                case "webhook": {
                    const e = int(picks.e.value);
                    const body = JSON.stringify({
                        eventId: `${id}:${e}`,
                        paymentId: id,
                        type: EVENT_TYPE[e],
                    });
                    // biome-ignore lint/performance/noAwaitInLoops: a trace is a sequence of steps
                    const res = await checkout.webhook(
                        "spec",
                        new Headers(),
                        body
                    );
                    res._unsafeUnwrap(); // throws when the service refused the event
                    if (EVENT_TYPE[e] === "paid") {
                        providerPaid.add(id);
                    }
                    break;
                }
                case "customerPays":
                    providerPaid.add(id);
                    break;
                case "adminComplete":
                    // Refused unless pending and the provider holds the money.
                    await checkout.complete(id);
                    break;
                case "accountFunds": {
                    const { account } = await f.state(id);
                    await f.db
                        .update(tradingAccounts)
                        .set({ phaseIndex: fundedPhase })
                        .where(eq(tradingAccounts.id, account?.id ?? ""));
                    break;
                }
                case "adminRefund": {
                    const res = await checkout.refund(id);
                    if (!res._unsafeUnwrap().requested) {
                        throw new Error(
                            "the spec provider refunds asynchronously"
                        );
                    }
                    break;
                }
                case "markPaid": {
                    const res = await markCommissionPaid(
                        f.db,
                        firm,
                        affiliateId,
                        affiliateId
                    );
                    res._unsafeUnwrap(); // the spec pays only a positive Payable
                    break;
                }
                default:
                    throw new Error(`unknown action ${action}`);
            }

            const at = `state ${raw["#meta"].index} after ${action}`;
            const real = await f.state(id);
            expect(real.status, at).toBe(s.status);
            expect(real.accounts, at).toBe(int(s.accounts));
            expect(real.accountFailed, at).toBe(s.accountFailed);
            expect(await seenIds(id), at).toEqual(ints(s.seen));
            const c = await f.commission(id, affiliateId);
            unit ||= c.amount ?? 0;
            expect(c.status, at).toBe(s.commission);
            expect(c.paid, at).toBe(s.commissionPaid);
            expect(c.clawbacks, at).toBe(int(s.clawback));
            expect(unit ? c.paidOut / unit : 0, at).toBe(int(s.paidOut));
        }
    });
});
