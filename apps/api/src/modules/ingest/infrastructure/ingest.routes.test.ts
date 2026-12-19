import type { Db } from "@propfirmcore/db";
import { asValue } from "awilix";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "@/app.ts";
import { createAppContainer } from "@/container.ts";
import type { BrokerSecrets } from "@/modules/brokers/index.ts";
import { defaultFirmPath, loadFirmFromPath } from "@/modules/firm/index.ts";
import type { IngestPublish } from "@/modules/ingest/domain/ingest-bus.ts";
import type { Payouts } from "@/modules/payouts/index.ts";
import type { Auth } from "@/shared/auth.ts";

// Idempotency is covered by idempotency.int.test.ts; it needs Postgres.
vi.mock("@/shared/idempotency.ts", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/shared/idempotency.ts")>()),
    idempotency: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));

vi.mock("@/modules/trading-accounts/index.ts", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("@/modules/trading-accounts/index.ts")
    >()),
    getById: vi.fn(),
}));

const { getById } = await import("@/modules/trading-accounts/index.ts");
const fillsFrozen = vi.fn(async () => false);

const auth = {
    handler: () => new Response("not found", { status: 404 }),
    api: {
        getSession: async () => null,
        // The apiKey plugin: "secret" is loopback's Ingest key, "other" mock's.
        verifyApiKey: ({ body }: { body: { key: string } }) => {
            const broker = { secret: "loopback", other: "mock" }[body.key];
            return Promise.resolve(
                broker
                    ? {
                          valid: true,
                          key: { id: `key_${broker}`, referenceId: broker },
                      }
                    : { valid: false, key: null }
            );
        },
        generateOpenAPISchema: async () => ({
            paths: { "/sign-in/email": { post: {} } },
        }),
    },
} as unknown as Auth;

function secretsOf(keys: Record<string, string>): BrokerSecrets {
    return new Map(
        Object.entries(keys).map(([id, k]) => [
            id,
            { hasIngestKey: Boolean(k), bridgeKey: null },
        ])
    );
}

const firm = loadFirmFromPath(defaultFirmPath());

const account = {
    id: "acc_1",
    userId: "u1",
    productId: "50k",
    phaseIndex: 0,
    status: "active" as const,
    startBalance: 50_000,
    equity: 50_000,
    balance: 50_000,
    peakEquity: 50_000,
    dailyStartEquity: 50_000,
    tradingDayKey: "2026-01-01",
    tradingDays: [] as string[],
    dailyPnls: [],
    ruleset: {
        profitTarget: 0,
        maxDrawdown: 1,
        dailyDrawdown: 1,
        minTradingDays: 0,
    },
    brokerId: "loopback",
    brokerLogin: "acc_1",
    brokerPassword: "loopback",
};

const snapshot = {
    externalId: "s1",
    equity: 5_100_000,
    balance: 5_000_000,
    currency: "USD",
    ts: "2026-01-01T00:00:00.000Z",
    positions: [],
};

const fill = {
    externalId: "f1",
    positionId: "p1",
    symbol: "EURUSD",
    class: "fx" as const,
    qty: 1,
    price: 1.1,
    side: "buy" as const,
    ts: "2026-01-01T00:00:00.000Z",
    multiplier: 1,
    tickSize: 0.0001,
    currency: "USD",
};

function app(
    publish: IngestPublish,
    secrets: BrokerSecrets = secretsOf({ loopback: "secret" })
) {
    return createApp(
        createAppContainer().register({
            db: asValue({} as Db),
            auth: asValue(auth),
            firmHolder: asValue({ current: firm }),
            secrets: asValue(secrets),
            publish: asValue(publish),
            payouts: asValue({ fillsFrozen } as unknown as Payouts),
        })
    );
}

const key = {
    authorization: "Bearer secret",
    "idempotency-key": "k1",
};

describe("ingest http", () => {
    it("404 snapshot does not publish", async () => {
        vi.mocked(getById).mockResolvedValue(null);
        const publish: IngestPublish = {
            snapshot: vi.fn(),
            fills: vi.fn(),
        };
        const res = await app(publish).request(
            "/v1/ingest/trading-accounts/acc_1/snapshots",
            {
                method: "POST",
                headers: { ...key, "content-type": "application/json" },
                body: JSON.stringify(snapshot),
            }
        );
        expect(res.status).toBe(404);
        expect(publish.snapshot).not.toHaveBeenCalled();
    });

    it("202 snapshot", async () => {
        vi.mocked(getById).mockResolvedValue(account);
        const publish: IngestPublish = {
            snapshot: vi.fn(),
            fills: vi.fn(),
        };
        const res = await app(publish).request(
            "/v1/ingest/trading-accounts/acc_1/snapshots",
            {
                method: "POST",
                headers: { ...key, "content-type": "application/json" },
                body: JSON.stringify(snapshot),
            }
        );
        expect(res.status).toBe(202);
        expect(await res.json()).toEqual({
            accountId: "acc_1",
            externalId: "s1",
        });
        // Minor units on the wire, major units on the bus.
        const { currency: _, ...rest } = snapshot;
        expect(publish.snapshot).toHaveBeenCalledWith({
            accountId: "acc_1",
            ...rest,
            equity: 51_000,
            balance: 50_000,
        });
    });

    it("422 when the snapshot is not in the firm currency", async () => {
        vi.mocked(getById).mockResolvedValue(account);
        const publish: IngestPublish = { snapshot: vi.fn(), fills: vi.fn() };
        const res = await app(publish).request(
            "/v1/ingest/trading-accounts/acc_1/snapshots",
            {
                method: "POST",
                headers: { ...key, "content-type": "application/json" },
                body: JSON.stringify({ ...snapshot, currency: "EUR" }),
            }
        );
        expect(res.status).toBe(422);
        expect((await res.json()).code).toBe("currency_mismatch");
        expect(publish.snapshot).not.toHaveBeenCalled();
    });

    it("202 fills", async () => {
        vi.mocked(getById).mockResolvedValue(account);
        const publish: IngestPublish = {
            snapshot: vi.fn(),
            fills: vi.fn(),
        };
        const res = await app(publish).request(
            "/v1/ingest/trading-accounts/acc_1/fills",
            {
                method: "POST",
                headers: { ...key, "content-type": "application/json" },
                body: JSON.stringify({ fills: [fill] }),
            }
        );
        expect(res.status).toBe(202);
        expect(await res.json()).toEqual({
            accountId: "acc_1",
            externalIds: ["f1"],
        });
        expect(publish.fills).toHaveBeenCalledWith({
            accountId: "acc_1",
            fills: [fill],
        });
    });

    it("409 fills when frozen does not publish", async () => {
        vi.mocked(getById).mockResolvedValue(account);
        fillsFrozen.mockResolvedValueOnce(true);
        const publish: IngestPublish = {
            snapshot: vi.fn(),
            fills: vi.fn(),
        };
        const res = await app(publish).request(
            "/v1/ingest/trading-accounts/acc_1/fills",
            {
                method: "POST",
                headers: { ...key, "content-type": "application/json" },
                body: JSON.stringify({ fills: [fill] }),
            }
        );
        expect(res.status).toBe(409);
        expect(publish.fills).not.toHaveBeenCalled();
    });

    it("202 snapshot when frozen", async () => {
        vi.mocked(getById).mockResolvedValue(account);
        fillsFrozen.mockResolvedValueOnce(true);
        const publish: IngestPublish = {
            snapshot: vi.fn(),
            fills: vi.fn(),
        };
        const res = await app(publish).request(
            "/v1/ingest/trading-accounts/acc_1/snapshots",
            {
                method: "POST",
                headers: { ...key, "content-type": "application/json" },
                body: JSON.stringify(snapshot),
            }
        );
        expect(res.status).toBe(202);
        expect(publish.snapshot).toHaveBeenCalled();
    });

    it.each([
        ["snapshots", snapshot],
        ["fills", { fills: [fill] }],
    ])("422 %s without Idempotency-Key", async (path, body) => {
        vi.mocked(getById).mockResolvedValue(account);
        const publish: IngestPublish = { snapshot: vi.fn(), fills: vi.fn() };
        const res = await app(publish).request(
            `/v1/ingest/trading-accounts/acc_1/${path}`,
            {
                method: "POST",
                headers: {
                    authorization: "Bearer secret",
                    "content-type": "application/json",
                },
                body: JSON.stringify(body),
            }
        );
        expect(res.status).toBe(422);
        const problem = (await res.json()) as { errors: { path: string }[] };
        expect(problem.errors.map((e) => e.path)).toContain("idempotency-key");
        expect(publish.snapshot).not.toHaveBeenCalled();
        expect(publish.fills).not.toHaveBeenCalled();
    });

    it("404 when key is other broker", async () => {
        vi.mocked(getById).mockResolvedValue(account);
        const publish: IngestPublish = {
            snapshot: vi.fn(),
            fills: vi.fn(),
        };
        const res = await app(
            publish,
            secretsOf({ loopback: "secret", mock: "other" })
        ).request("/v1/ingest/trading-accounts/acc_1/snapshots", {
            method: "POST",
            headers: {
                authorization: "Bearer other",
                "idempotency-key": "k1",
                "content-type": "application/json",
            },
            body: JSON.stringify(snapshot),
        });
        expect(res.status).toBe(404);
        expect(publish.snapshot).not.toHaveBeenCalled();
    });

    it("503 when publish throws", async () => {
        vi.mocked(getById).mockResolvedValue(account);
        const publish: IngestPublish = {
            snapshot: () => Promise.reject(new Error("down")),
            fills: vi.fn(),
        };
        const res = await app(publish).request(
            "/v1/ingest/trading-accounts/acc_1/snapshots",
            {
                method: "POST",
                headers: { ...key, "content-type": "application/json" },
                body: JSON.stringify(snapshot),
            }
        );
        expect(res.status).toBe(503);
    });

    it.each([
        ["offset", "2026-01-01T01:00:00+01:00"],
        ["no zone", "2026-01-01T00:00:00"],
        ["date only", "2026-01-01"],
        ["garbage", "yesterday"],
    ])("422 when ts is not ISO 8601 UTC (%s)", async (_, ts) => {
        vi.mocked(getById).mockResolvedValue(account);
        const publish: IngestPublish = { snapshot: vi.fn(), fills: vi.fn() };
        const headers = { ...key, "content-type": "application/json" };
        const base = "/v1/ingest/trading-accounts/acc_1";
        const snap = await app(publish).request(`${base}/snapshots`, {
            method: "POST",
            headers,
            body: JSON.stringify({ ...snapshot, ts }),
        });
        const fills = await app(publish).request(`${base}/fills`, {
            method: "POST",
            headers,
            body: JSON.stringify({ fills: [{ ...fill, ts }] }),
        });
        expect(snap.status).toBe(422);
        expect(fills.status).toBe(422);
        expect(publish.snapshot).not.toHaveBeenCalled();
        expect(publish.fills).not.toHaveBeenCalled();
    });
});
