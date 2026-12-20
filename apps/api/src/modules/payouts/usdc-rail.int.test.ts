// The USDC rail end to end against a Circle mock this file runs: entity
// secret ciphertext per request, transfer, ECDSA-signed notifications, poll.
import {
    constants,
    createSign,
    generateKeyPairSync,
    privateDecrypt,
} from "node:crypto";
import type { ServerResponse } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createDb, payouts } from "@propfirmcore/db";
import { putFirm } from "@propfirmcore/test-utils/firm-fixture";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, inject, it as test } from "vitest";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import { reconcilePayouts } from "@/modules/payouts/application/reconcile-payouts.ts";
import {
    seedPendingPayout,
    TEST_DATA_KEY,
} from "@/modules/payouts/rail-payout.fixture.ts";
import { createDataKey } from "@/shared/data-key.ts";

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;
const origin = { origin: new URL(base).origin };
const txPath = /^\/v1\/w3s\/transactions\/(?<id>[^/]+)$/u;
const ENTITY_SECRET = "a".repeat(64);
const WALLET = "11111111-2222-4333-8444-555555555555";
const TOKEN = "66666666-7777-4888-8999-000000000000";
const ADDRESS = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";

const { db, pool } = createDb(inject("databaseUrl"));
const dataKey = createDataKey(TEST_DATA_KEY);
const seedFirm = loadFirmFromPath(defaultFirmPath());
// Circle's entity key (RSA) and its notification key (P-256 ECDSA).
const entityKeys = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const notifyKeys = generateKeyPairSync("ec", {
    namedCurve: "P-256",
    publicKeyEncoding: { type: "spki", format: "der" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const circle = {
    ciphertexts: new Set<string>(),
    reusedCiphertext: 0,
    badSecret: 0,
    transfers: new Map<
        string,
        { state: string; idempotencyKey: string; body: Record<string, unknown> }
    >(),
};

function reply(res: ServerResponse, code: number, body: unknown) {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
}

const mock = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
        raw += c;
    });
    req.on("end", () => {
        const url = req.url ?? "";
        if (req.headers.authorization !== "Bearer TEST_API_KEY:abc:def") {
            reply(res, 401, {});
            return;
        }
        if (url === "/v1/w3s/config/entity/publicKey") {
            reply(res, 200, { data: { publicKey: entityKeys.publicKey } });
            return;
        }
        if (url === "/v2/notifications/publicKey/key-1") {
            reply(res, 200, {
                data: {
                    publicKey: notifyKeys.publicKey.toString("base64"),
                    algorithm: "ECDSA_SHA_256",
                },
            });
            return;
        }
        if (
            req.method === "POST" &&
            url === "/v1/w3s/developer/transactions/transfer"
        ) {
            const body = JSON.parse(raw) as Record<string, unknown>;
            const ct = String(body.entitySecretCiphertext);
            if (circle.ciphertexts.has(ct)) {
                circle.reusedCiphertext += 1;
            }
            circle.ciphertexts.add(ct);
            const plain = privateDecrypt(
                {
                    key: entityKeys.privateKey,
                    padding: constants.RSA_PKCS1_OAEP_PADDING,
                    oaepHash: "sha256",
                },
                Buffer.from(ct, "base64")
            ).toString("hex");
            if (plain !== ENTITY_SECRET) {
                circle.badSecret += 1;
                reply(res, 400, { message: "bad entity secret" });
                return;
            }
            const id = crypto.randomUUID();
            circle.transfers.set(id, {
                state: "INITIATED",
                idempotencyKey: String(body.idempotencyKey),
                body,
            });
            reply(res, 201, { data: { id, state: "INITIATED" } });
            return;
        }
        const tx = txPath.exec(url);
        const t = circle.transfers.get(tx?.groups?.id ?? "");
        if (tx && t) {
            reply(res, 200, {
                data: {
                    transaction: {
                        id: tx.groups?.id,
                        state: t.state,
                        txHash: t.state === "COMPLETE" ? "0xabc" : null,
                    },
                },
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

function call(method: string, path: string, body?: unknown) {
    return fetch(`${base}${path}`, {
        method,
        headers: {
            ...origin,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            cookie: admin,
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

function notify(id: string, state: string, refId: string) {
    const body = JSON.stringify({
        subscriptionId: "sub-1",
        notificationId: crypto.randomUUID(),
        notificationType: "transactions.outbound",
        notification: { id, state, refId, txHash: "0xabc" },
        timestamp: new Date().toISOString(),
        version: 2,
    });
    return fetch(`${base}/payout-webhooks/usdc`, {
        method: "POST",
        headers: {
            "content-type": "application/json",
            "x-circle-key-id": "key-1",
            "x-circle-signature": createSign("SHA256")
                .update(body)
                .sign(notifyKeys.privateKey, "base64"),
        },
        body,
    });
}

async function payout(id: string) {
    return (await (await call("GET", `/payouts/${id}`)).json()) as {
        status: string;
        attempt: number;
        providerRef: string | null;
    };
}

const wallet = {
    kind: "crypto" as const,
    format: "evm" as const,
    holderName: "Rail",
    address: ADDRESS,
};

beforeAll(async () => {
    await new Promise<void>((r) => mock.listen(0, r));
    const signin = await call("POST", "/auth/sign-in/email", {
        email: "admin@example.com",
        password: "changeme",
    });
    admin = cookie(signin);
    const creds = await call("PUT", "/payout-rails/usdc/credentials", {
        apiKey: "TEST_API_KEY:abc:def",
        entitySecret: ENTITY_SECRET,
        walletId: WALLET,
        tokenId: TOKEN,
        apiUrl: `http://localhost:${(mock.address() as AddressInfo).port}`,
    });
    if (creds.status !== 200) {
        throw new Error(`usdc credentials: ${creds.status}`);
    }
    const live = await firm();
    const put = await putFirmBody({
        ...live,
        payout: { ...live.payout, rails: { crypto: "usdc" } },
    });
    if (put.status !== 200) {
        throw new Error(`firm with usdc: ${put.status}`);
    }
});

afterAll(async () => {
    const live = await firm();
    const { rails: _, ...manual } = live.payout;
    await putFirmBody({ ...live, payout: manual });
    mock.close();
    await pool.end();
});

test("pay sends USDC from the firm wallet; signed notifications settle it", {
    timeout: 30_000,
}, async () => {
    const head = await fetch(`${base}/payout-webhooks/usdc`, {
        method: "HEAD",
    });
    expect(head.status).toBe(200);

    const { id } = await seedPendingPayout(
        db,
        dataKey,
        seedFirm,
        123.45,
        wallet
    );
    expect((await call("POST", `/payouts/${id}/approve`)).status).toBe(200);
    const paying = await call("POST", `/payouts/${id}/pay`);
    expect(paying.status).toBe(200);
    const sent = (await paying.json()) as {
        status: string;
        providerRef: string;
    };
    expect(sent.status).toBe("sending");
    const t1 = circle.transfers.get(sent.providerRef);
    expect(t1?.body).toMatchObject({
        walletId: WALLET,
        tokenId: TOKEN,
        destinationAddress: ADDRESS,
        amounts: ["123.45"],
        refId: `${id}:1`,
    });

    // Failed on chain: back to approved; attempt 2 has a new idempotency key.
    expect((await notify(sent.providerRef, "FAILED", `${id}:1`)).status).toBe(
        200
    );
    expect(await payout(id)).toMatchObject({ status: "approved", attempt: 1 });
    const again = (await (await call("POST", `/payouts/${id}/pay`)).json()) as {
        providerRef: string;
    };
    expect(circle.transfers.get(again.providerRef)?.idempotencyKey).not.toBe(
        t1?.idempotencyKey
    );
    expect(circle.reusedCiphertext).toBe(0);
    expect(circle.badSecret).toBe(0);

    const forged = await fetch(`${base}/payout-webhooks/usdc`, {
        method: "POST",
        headers: {
            "content-type": "application/json",
            "x-circle-key-id": "key-1",
            "x-circle-signature": "MEUCIQ==",
        },
        body: "{}",
    });
    expect(forged.status).toBe(401);

    const done = await notify(again.providerRef, "COMPLETE", `${id}:2`);
    expect(await done.json()).toEqual({ ok: true, payoutId: id });
    expect(await payout(id)).toMatchObject({
        status: "paid",
        providerRef: again.providerRef,
    });
});

test("reconcile polls Circle for a transfer it never heard back on", async () => {
    const { id } = await seedPendingPayout(db, dataKey, seedFirm, 50, wallet);
    expect((await call("POST", `/payouts/${id}/approve`)).status).toBe(200);
    const sent = (await (await call("POST", `/payouts/${id}/pay`)).json()) as {
        providerRef: string;
    };
    await db
        .update(payouts)
        .set({ sendingSince: new Date(Date.now() - 2 * 3_600_000) })
        .where(eq(payouts.id, id));
    const t = circle.transfers.get(sent.providerRef);
    if (t) {
        t.state = "COMPLETE";
    }
    await reconcilePayouts(db, await firm(), dataKey);
    expect((await payout(id)).status).toBe("paid");
});
