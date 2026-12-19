// The webhook rail end to end: the API under test sends to a payer service
// this file runs, and the payer calls back signed.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
    createDb,
    payoutRailCredentials,
    payoutRailEvents,
} from "@propfirmcore/db";
import { putFirm } from "@propfirmcore/test-utils/firm-fixture";
import { eq } from "drizzle-orm";
import { Webhook } from "standardwebhooks";
import { afterAll, beforeAll, expect, inject, it as test } from "vitest";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import {
    seedPendingPayout,
    TEST_DATA_KEY,
} from "@/modules/payouts/rail-payout.fixture.ts";
import { createDataKey } from "@/shared/data-key.ts";

// Same webhook secret as payouts.replay.int.test.ts: both write the one row.
const SIGNING_SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;
const origin = { origin: new URL(base).origin };

const { db, pool } = createDb(inject("databaseUrl"));
const dataKey = createDataKey(TEST_DATA_KEY);
const seedFirm = loadFirmFromPath(defaultFirmPath());

interface Sent {
    amount: number;
    attempt: number;
    key: string;
    verified: boolean;
}
const sends: Sent[] = [];
let refuseNext = false;
const payer = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => {
        body += c;
    });
    req.on("end", () => {
        let verified = true;
        try {
            new Webhook(SIGNING_SECRET).verify(
                body,
                req.headers as Record<string, string>
            );
        } catch {
            verified = false;
        }
        const j = JSON.parse(body) as Omit<Sent, "verified">;
        sends.push({ ...j, verified });
        if (refuseNext) {
            refuseNext = false;
            res.writeHead(422, { "content-type": "application/json" });
            res.end(JSON.stringify({ detail: "account closed" }));
            return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ref: `rail-${j.key}` }));
    });
});

let admin = "";

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

function call(method: string, path: string, body?: unknown, extra = {}) {
    return fetch(`${base}${path}`, {
        method,
        headers: {
            ...origin,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            cookie: admin,
            ...extra,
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

function callback(
    type: "payout.sent" | "payout.failed",
    key: string,
    id = crypto.randomUUID(),
    secret = SIGNING_SECRET
) {
    const body = JSON.stringify({ type, key, ref: `cb-${key}` });
    const now = new Date();
    return fetch(`${base}/payout-webhooks/webhook`, {
        method: "POST",
        headers: {
            "content-type": "application/json",
            "webhook-id": id,
            "webhook-timestamp": String(Math.floor(now.getTime() / 1000)),
            "webhook-signature": new Webhook(secret).sign(id, now, body),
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
    await new Promise<void>((r) => payer.listen(0, r));
    const signin = await call("POST", "/auth/sign-in/email", {
        email: "admin@example.com",
        password: "changeme",
    });
    admin = cookie(signin);
});

afterAll(async () => {
    // Back to paying by hand, so other files' pay calls mark paid.
    const live = await firm();
    const { rails: _, webhookUrl: __, ...manual } = live.payout;
    await putFirmBody({ ...live, payout: manual });
    payer.close();
    await pool.end();
});

test("webhook rail: send, refuse, retry, stale and duplicate callbacks", {
    timeout: 30_000,
}, async () => {
    const url = `http://localhost:${(payer.address() as AddressInfo).port}/payouts`;

    const live = await firm();
    const withRail = {
        ...live,
        payout: { ...live.payout, rails: { bank: "webhook" }, webhookUrl: url },
    };
    // Credentials first: a rail with none is refused.
    await db
        .delete(payoutRailCredentials)
        .where(eq(payoutRailCredentials.rail, "webhook"));
    const early = await putFirmBody(withRail);
    expect(early.status).toBe(422);
    expect((await early.json()).code).toBe("rail_credentials_missing");
    const creds = await call("PUT", "/payout-rails/webhook/credentials", {
        signingSecret: SIGNING_SECRET,
    });
    expect(creds.status).toBe(200);
    expect((await creds.json()).last4).toBe("LaSw");
    const put = await putFirmBody(withRail);
    expect(put.status).toBe(200);

    const { id } = await seedPendingPayout(db, dataKey, seedFirm, 100);
    expect((await call("POST", `/payouts/${id}/approve`)).status).toBe(200);

    // The rail pays it, so the bank batch leaves it out.
    const csv = await (await call("GET", "/payouts/export")).text();
    expect(csv).not.toContain(id);

    // Attempt 1: the payer refuses at once, so it is back to approved.
    refuseNext = true;
    const refused = await call("POST", `/payouts/${id}/pay`);
    expect(refused.status).toBe(502);
    expect((await refused.json()).code).toBe("rail_refused");
    expect(await payout(id)).toMatchObject({
        status: "approved",
        attempt: 1,
    });

    // Attempt 2: accepted, sending until the payer calls back.
    const paying = await call("POST", `/payouts/${id}/pay`);
    expect(paying.status).toBe(200);
    expect(await paying.json()).toMatchObject({
        status: "sending",
        attempt: 2,
        rail: "webhook",
        providerRef: `rail-${id}:2`,
    });
    expect(sends.map((s) => [s.key, s.attempt, s.amount, s.verified])).toEqual([
        [`${id}:1`, 1, 10_000, true],
        [`${id}:2`, 2, 10_000, true],
    ]);

    // Pay again while sending: no second send.
    expect((await call("POST", `/payouts/${id}/pay`)).status).toBe(200);
    expect(sends).toHaveLength(2);

    const reject = await call("POST", `/payouts/${id}/reject`);
    expect(reject.status).toBe(409);
    expect((await reject.json()).code).toBe("payout_sending");

    const forged = await callback(
        "payout.sent",
        `${id}:2`,
        undefined,
        "whsec_bm90LXRoZS1zZWNyZXQtYXQtYWxsLW5vcGU="
    );
    expect(forged.status).toBe(401);

    // A late report for attempt 1 changes nothing.
    expect((await callback("payout.sent", `${id}:1`)).status).toBe(200);
    expect((await payout(id)).status).toBe("sending");

    const eventId = crypto.randomUUID();
    const sent = await callback("payout.sent", `${id}:2`, eventId);
    expect(sent.status).toBe(200);
    expect(await sent.json()).toEqual({ ok: true, payoutId: id });
    expect(await payout(id)).toMatchObject({
        status: "paid",
        providerRef: `cb-${id}:2`,
    });

    // The payer retries the same event: applied once.
    expect((await callback("payout.sent", `${id}:2`, eventId)).status).toBe(
        200
    );
    const seen = await db
        .select()
        .from(payoutRailEvents)
        .where(eq(payoutRailEvents.eventId, eventId));
    expect(seen).toHaveLength(1);
});
