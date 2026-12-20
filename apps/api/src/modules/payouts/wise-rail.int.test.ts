// The Wise rail end to end against a Wise mock this file runs: recipient on
// save, quote, transfer + fund (with an SCA challenge), signed webhooks.
import { createSign, createVerify, generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
    createDb,
    payoutDestinationCopies,
    payoutDestinations,
} from "@propfirmcore/db";
import { putFirm } from "@propfirmcore/test-utils/firm-fixture";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, inject, it as test } from "vitest";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import {
    seedPendingPayout,
    TEST_DATA_KEY,
} from "@/modules/payouts/rail-payout.fixture.ts";
import { createDataKey } from "@/shared/data-key.ts";

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;
const origin = { origin: new URL(base).origin };
const uuid = /^[0-9a-f-]{36}$/u;
const fundPath = /^\/v3\/profiles\/42\/transfers\/(?<id>\d+)\/payments$/u;
const transferPath = /^\/v1\/transfers\/(?<id>\d+)(?<cancel>\/cancel)?$/u;

const { db, pool } = createDb(inject("databaseUrl"));
const dataKey = createDataKey(TEST_DATA_KEY);
const seedFirm = loadFirmFromPath(defaultFirmPath());
const pem = { type: "spki", format: "pem" } as const;
const pemPriv = { type: "pkcs8", format: "pem" } as const;
// Wise signs webhooks with its key; we sign SCA challenges with ours.
const wiseKeys = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: pem,
    privateKeyEncoding: pemPriv,
});
const scaKeys = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: pem,
    privateKeyEncoding: pemPriv,
});

const wise = {
    accounts: [] as Record<string, unknown>[],
    transfers: new Map<
        string,
        { status: string; customerTransactionId: string }
    >(),
    scaSigned: 0,
    rejectNextFund: false as boolean,
};
let nextId = 1000;

function reply(
    res: import("node:http").ServerResponse,
    code: number,
    body: unknown,
    headers = {}
) {
    res.writeHead(code, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(body));
}

const mock = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
        raw += c;
    });
    req.on("end", () => {
        const url = req.url ?? "";
        const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        if (req.headers.authorization !== "Bearer wise-test-token") {
            reply(res, 401, { error: "unauthorized" });
            return;
        }
        if (req.method === "POST" && url === "/v1/accounts") {
            nextId += 1;
            wise.accounts.push({ ...body, id: nextId });
            reply(res, 200, { id: nextId });
            return;
        }
        if (req.method === "POST" && url === "/v3/profiles/42/quotes") {
            reply(res, 200, {
                id: crypto.randomUUID(),
                targetCurrency: body.targetCurrency,
                paymentOptions: [
                    {
                        payIn: "BANK_TRANSFER",
                        payOut: "BANK_TRANSFER",
                        fee: { total: 9 },
                        targetAmount: 1,
                    },
                    {
                        payIn: "BALANCE",
                        payOut: "BANK_TRANSFER",
                        fee: { total: 1.5 },
                        targetAmount: 90.12,
                    },
                ],
            });
            return;
        }
        if (req.method === "POST" && url === "/v1/transfers") {
            const ctid = String(body.customerTransactionId);
            const seen = [...wise.transfers].find(
                ([, t]) => t.customerTransactionId === ctid
            );
            if (seen) {
                reply(res, 200, {
                    id: Number(seen[0]),
                    status: seen[1].status,
                });
                return;
            }
            nextId += 1;
            wise.transfers.set(String(nextId), {
                status: "incoming_payment_waiting",
                customerTransactionId: ctid,
            });
            reply(res, 200, { id: nextId, status: "incoming_payment_waiting" });
            return;
        }
        const fund = fundPath.exec(url);
        if (req.method === "POST" && fund) {
            const ott = req.headers["x-2fa-approval"];
            if (!ott) {
                reply(res, 403, {}, { "x-2fa-approval": "ott-123" });
                return;
            }
            const ok = createVerify("SHA256")
                .update(String(ott))
                .verify(
                    scaKeys.publicKey,
                    String(req.headers["x-signature"]),
                    "base64"
                );
            if (!ok) {
                reply(res, 403, {}, { "x-2fa-approval": "ott-123" });
                return;
            }
            wise.scaSigned += 1;
            if (wise.rejectNextFund) {
                wise.rejectNextFund = false;
                reply(res, 201, {
                    status: "REJECTED",
                    errorCode: "balance.insufficient-funds",
                });
                return;
            }
            const t = wise.transfers.get(fund.groups?.id ?? "");
            if (t) {
                t.status = "processing";
            }
            reply(res, 201, { status: "COMPLETED" });
            return;
        }
        const transfer = transferPath.exec(url);
        if (transfer) {
            const t = wise.transfers.get(transfer.groups?.id ?? "");
            if (!t) {
                reply(res, 404, {});
                return;
            }
            if (req.method === "PUT" && transfer.groups?.cancel) {
                t.status = "cancelled";
            }
            reply(res, 200, {
                id: Number(transfer.groups?.id),
                status: t.status,
            });
            return;
        }
        reply(res, 404, { url });
    });
});

let admin = "";

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

function call(method: string, path: string, body?: unknown, who = admin) {
    return fetch(`${base}${path}`, {
        method,
        headers: {
            ...origin,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            cookie: who,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

async function firm() {
    return (await (await call("GET", "/firm")).json()) as typeof seedFirm;
}

function putFirmBody(body: unknown) {
    return putFirm(`${base}/firm`, {
        method: "PUT",
        headers: {
            ...origin,
            "content-type": "application/json",
            cookie: admin,
        },
        body: JSON.stringify(body),
    });
}

/** Wise's state-change webhook, signed with Wise's key unless `key` says otherwise. */
function stateChange(
    transferId: string,
    state: string,
    key = wiseKeys.privateKey
) {
    const body = JSON.stringify({
        event_type: "transfers#state-change",
        schema_version: "4.0.0",
        data: {
            resource: {
                type: "transfer",
                id: Number(transferId),
                profile_id: 42,
            },
            current_state: state,
            previous_state: "processing",
            occurred_at: new Date().toISOString(),
        },
    });
    return fetch(`${base}/payout-webhooks/wise`, {
        method: "POST",
        headers: {
            "content-type": "application/json",
            "x-signature-sha256": createSign("SHA256")
                .update(body)
                .sign(key, "base64"),
            "x-delivery-id": crypto.randomUUID(),
        },
        body,
    });
}

async function payout(id: string) {
    return (await (await call("GET", `/payouts/${id}`)).json()) as {
        status: string;
        attempt: number;
        rail: string | null;
        providerRef: string | null;
    };
}

beforeAll(async () => {
    await new Promise<void>((r) => mock.listen(0, r));
    const signin = await call("POST", "/auth/sign-in/email", {
        email: "admin@example.com",
        password: "changeme",
    });
    admin = cookie(signin);
    const creds = await call("PUT", "/payout-rails/wise/credentials", {
        apiToken: "wise-test-token",
        profileId: "42",
        webhookPublicKey: wiseKeys.publicKey,
        scaPrivateKey: scaKeys.privateKey,
        apiUrl: `http://localhost:${(mock.address() as AddressInfo).port}`,
    });
    if (creds.status !== 200) {
        throw new Error(`wise credentials: ${creds.status}`);
    }
    const live = await firm();
    const put = await putFirmBody({
        ...live,
        payout: { ...live.payout, rails: { bank: "wise" } },
    });
    if (put.status !== 200) {
        throw new Error(`firm with wise: ${put.status}`);
    }
});

afterAll(async () => {
    const live = await firm();
    const { rails: _, ...manual } = live.payout;
    await putFirmBody({ ...live, payout: manual });
    mock.close();
    await pool.end();
});

test("saving a bank destination registers it at Wise; quote shows the fee", async () => {
    const signup = await call("POST", "/auth/sign-up/email", {
        name: "Wise Trader",
        email: `wise${Date.now()}@example.com`,
        password: "password12",
    });
    const trader = cookie(signup);
    const added = await call(
        "POST",
        "/payout-destinations",
        {
            kind: "bank",
            format: "iban",
            holderName: "Ann Lee",
            currency: "EUR",
            iban: "DE89370400440532013000",
        },
        trader
    );
    expect(added.status).toBe(201);
    const { id } = (await added.json()) as { id: string };
    const [row] = await db
        .select({ providerRef: payoutDestinations.providerRef })
        .from(payoutDestinations)
        .where(eq(payoutDestinations.id, id));
    expect(row?.providerRef).toBe(String(wise.accounts.at(-1)?.id));
    expect(wise.accounts.at(-1)).toMatchObject({
        type: "iban",
        currency: "EUR",
        profile: 42,
        accountHolderName: "Ann Lee",
    });

    const quote = await call(
        "POST",
        `/payout-destinations/${id}/quote`,
        { amount: 10_000 },
        trader
    );
    expect(quote.status).toBe(200);
    expect(await quote.json()).toEqual({
        fee: 150,
        received: 9012,
        currency: "EUR",
    });

    const ach = await call(
        "POST",
        "/payout-destinations",
        {
            kind: "bank",
            format: "ach",
            holderName: "Ann Lee",
            currency: "USD",
            routingNumber: "011000015",
            accountNumber: "123456789",
            accountType: "checking",
        },
        trader
    );
    expect(ach.status).toBe(422);
    expect((await ach.json()).code).toBe("destination_refused");
});

test("pay creates, funds (SCA) and settles a Wise transfer; refunded goes back; rejected funding cancels", {
    timeout: 30_000,
}, async () => {
    const { id } = await seedPendingPayout(db, dataKey, seedFirm, 100);
    expect((await call("POST", `/payouts/${id}/approve`)).status).toBe(200);
    const accountsBefore = wise.accounts.length;

    // No recipient on this destination yet: send registers one and keeps it.
    const paying = await call("POST", `/payouts/${id}/pay`);
    expect(paying.status).toBe(200);
    const sent = (await paying.json()) as {
        status: string;
        providerRef: string;
    };
    expect(sent.status).toBe("sending");
    expect(wise.accounts).toHaveLength(accountsBefore + 1);
    expect(wise.scaSigned).toBeGreaterThan(0);
    const t1 = wise.transfers.get(sent.providerRef);
    expect(t1?.customerTransactionId).toMatch(uuid);
    const [copy] = await db
        .select({ providerRef: payoutDestinationCopies.providerRef })
        .from(payoutDestinationCopies)
        .where(eq(payoutDestinationCopies.payoutId, id));
    expect(copy?.providerRef).toBe(String(wise.accounts.at(-1)?.id));

    expect(
        (
            await stateChange(
                sent.providerRef,
                "outgoing_payment_sent",
                scaKeys.privateKey
            )
        ).status
    ).toBe(401);

    // Funds came back: attempt 1 failed, back to approved.
    expect((await stateChange(sent.providerRef, "funds_refunded")).status).toBe(
        200
    );
    expect(await payout(id)).toMatchObject({ status: "approved", attempt: 1 });

    // Attempt 2 reuses the recipient, with a new transaction id.
    const again = await call("POST", `/payouts/${id}/pay`);
    expect(again.status).toBe(200);
    const second = (await again.json()) as {
        providerRef: string;
        attempt: number;
    };
    expect(second.attempt).toBe(2);
    expect(wise.accounts).toHaveLength(accountsBefore + 1);
    expect(
        wise.transfers.get(second.providerRef)?.customerTransactionId
    ).not.toBe(t1?.customerTransactionId);

    // A late event for attempt 1's transfer changes nothing.
    expect(
        (await stateChange(sent.providerRef, "outgoing_payment_sent")).status
    ).toBe(200);
    expect((await payout(id)).status).toBe("sending");

    const done = await stateChange(second.providerRef, "outgoing_payment_sent");
    expect(await done.json()).toEqual({ ok: true, payoutId: id });
    expect(await payout(id)).toMatchObject({
        status: "paid",
        providerRef: second.providerRef,
    });

    // Not enough balance: refused at once, and the transfer is cancelled.
    const { id: poor } = await seedPendingPayout(db, dataKey, seedFirm, 100);
    expect((await call("POST", `/payouts/${poor}/approve`)).status).toBe(200);
    wise.rejectNextFund = true;
    const refused = await call("POST", `/payouts/${poor}/pay`);
    expect(refused.status).toBe(502);
    expect((await refused.json()).code).toBe("rail_refused");
    expect(await payout(poor)).toMatchObject({
        status: "approved",
        attempt: 1,
    });
    expect([...wise.transfers.values()].at(-1)?.status).toBe("cancelled");
});
