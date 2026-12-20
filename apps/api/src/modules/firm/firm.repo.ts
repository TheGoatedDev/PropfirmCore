import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute } from "node:path";
import { createId } from "@paralleldrive/cuid2";
import type {
    BrokerWrite,
    FirmConfig,
    FirmConfigWrite,
    FirmSeed,
    ProductWrite,
} from "@propfirmcore/contracts/firm";
import {
    firmConfigSchema,
    firmSeedSchema,
    refineFirmConfig,
    upgradeFirmInput,
} from "@propfirmcore/contracts/firm";
import type { KycProvider } from "@propfirmcore/contracts/kyc";
import type { Db, Tx } from "@propfirmcore/db";
import {
    apikey,
    brands,
    brokers,
    firms,
    payments,
    phases,
    productBrokers,
    products,
    tradingAccounts,
} from "@propfirmcore/db";
import { eq, notInArray, sql } from "drizzle-orm";
import { ingestKeyPrefix, putIngestKey } from "@/modules/brokers/index.ts";
import { putCheckoutCredentials } from "@/modules/checkout/infrastructure/checkout-credentials.ts";
import { log } from "@/shared/logger.ts";

const require = createRequire(import.meta.url);

// Config files and rows are an edge: the cross-field checks go on here.
const firmConfigInput = firmConfigSchema.superRefine(refineFirmConfig);
const firmSeedInput = firmSeedSchema.superRefine(refineFirmConfig);

export function parseFirmConfig(input: unknown): FirmConfig {
    return firmConfigInput.parse(input);
}

export function loadFirmFromPath(path: string): FirmConfig {
    return parseFirmConfig(
        upgradeFirmInput(JSON.parse(readFileSync(path, "utf8")) as unknown)
    );
}

/** An absolute path, or a package specifier such as `@propfirmcore/config/firm.mock.json`. */
export function defaultFirmPath(
    fromEnv = "@propfirmcore/config/firm.example.json"
): string {
    return isAbsolute(fromEnv) ? fromEnv : require.resolve(fromEnv);
}

export function missingInUse(
    next: FirmConfigWrite,
    used: { products: string[]; brokers: string[] }
): string[] {
    const p = new Set(
        next.products.map((x) => x.id).filter((id): id is string => Boolean(id))
    );
    const b = new Set(
        next.brokers.map((x) => x.id).filter((id): id is string => Boolean(id))
    );
    return [
        ...used.products
            .filter((id) => !p.has(id))
            .map((id) => `product ${id}`),
        ...used.brokers.filter((id) => !b.has(id)).map((id) => `broker ${id}`),
    ];
}

export function unknownIds(
    next: FirmConfigWrite,
    current: { brokers: { id: string }[]; products: { id: string }[] }
): string[] {
    const b = new Set(current.brokers.map((x) => x.id));
    const p = new Set(current.products.map((x) => x.id));
    return [
        ...next.brokers
            .filter((x) => x.id && !b.has(x.id))
            .map((x) => `broker ${x.id}`),
        ...next.products
            .filter((x) => x.id && !p.has(x.id))
            .map((x) => `product ${x.id}`),
    ];
}

export function assembleFirm(input: {
    firm: typeof firms.$inferSelect;
    brands: (typeof brands.$inferSelect)[];
    brokers: (typeof brokers.$inferSelect)[];
    products: (typeof products.$inferSelect)[];
    productBrokers: (typeof productBrokers.$inferSelect)[];
    phases: (typeof phases.$inferSelect)[];
}): FirmConfig {
    const allow = new Map<string, string[]>();
    for (const row of input.productBrokers) {
        const list = allow.get(row.productId) ?? [];
        list.push(row.brokerId);
        allow.set(row.productId, list);
    }
    const byProduct = new Map<string, (typeof phases.$inferSelect)[]>();
    for (const row of input.phases) {
        const list = byProduct.get(row.productId) ?? [];
        list.push(row);
        byProduct.set(row.productId, list);
    }
    return parseFirmConfig({
        id: input.firm.id,
        name: input.firm.name,
        dailyClose: {
            tz: input.firm.dailyCloseTz,
            time: input.firm.dailyCloseTime,
        },
        modules: {
            affiliates: input.firm.modulesAffiliates,
            kyc: {
                enabled: input.firm.modulesKyc,
                gate: input.firm.modulesKycGate,
                provider: input.firm.modulesKycProvider as KycProvider,
            },
        },
        checkout: {
            provider: input.firm.checkoutProvider,
            currency: input.firm.checkoutCurrency,
        },
        payout: {
            ...input.firm.payoutSettings,
            onUncoverable: input.firm.payoutOnUncoverable,
        },
        affiliates: {
            rate: input.firm.affiliatesRate,
            cookieDays: input.firm.affiliatesCookieDays,
            windowMonths: input.firm.affiliatesWindowMonths,
        },
        brands: [...input.brands]
            .sort((a, b) => a.position - b.position)
            .map((b) => ({
                ...b.brand,
                id: b.id,
                name: b.name,
                hosts: b.hosts,
                listed: b.listed,
            })),
        brokers: input.brokers.map((br) => ({
            id: br.id,
            name: br.name,
            bridge: {
                provider: br.bridgeProvider,
                ...(br.bridgeUrl ? { url: br.bridgeUrl } : {}),
            },
        })),
        products: input.products.map((p) => {
            const payout =
                p.payoutSplit !== null &&
                p.payoutSplit !== undefined &&
                p.payoutMode
                    ? {
                          split: p.payoutSplit,
                          mode: p.payoutMode,
                          ...(p.payoutOnUncoverable
                              ? { onUncoverable: p.payoutOnUncoverable }
                              : {}),
                      }
                    : undefined;
            return {
                id: p.id,
                name: p.name,
                brandId: p.brandId,
                brokers: allow.get(p.id) ?? [],
                ...(payout ? { payout } : {}),
                ...(p.affiliateRate === null || p.affiliateRate === undefined
                    ? {}
                    : { affiliate: { rate: p.affiliateRate } }),
                phases: (byProduct.get(p.id) ?? [])
                    .sort((a, b) => a.idx - b.idx)
                    .map((ph) => ({
                        name: ph.name,
                        kind: ph.kind,
                        balance: ph.balance,
                        ...(ph.fee === null || ph.fee === undefined
                            ? {}
                            : { fee: ph.fee }),
                        ruleset: {
                            profitTarget: ph.profitTarget,
                            maxDrawdown: ph.maxDrawdown,
                            dailyDrawdown: ph.dailyDrawdown,
                            minTradingDays: ph.minTradingDays,
                            ...(ph.maxWarnings === null ||
                            ph.maxWarnings === undefined
                                ? {}
                                : { maxWarnings: ph.maxWarnings }),
                            ...(ph.consistency
                                ? { consistency: ph.consistency }
                                : {}),
                            ...(ph.weekend ? { weekend: ph.weekend } : {}),
                            ...(ph.maxLot ? { maxLot: ph.maxLot } : {}),
                        },
                    })),
            };
        }),
    });
}

export async function loadFirm(db: Db, id: string): Promise<FirmConfig> {
    const [row] = await db
        .select()
        .from(firms)
        .where(eq(firms.id, id))
        .limit(1);
    if (!row) {
        throw new Error(`firm ${id} not found`);
    }
    const [brandRows, brokerRows, productRows, pbRows, phaseRows] =
        await Promise.all([
            db.select().from(brands),
            // Config order: an UPDATE moves a row, so heap order is not stable.
            db.select().from(brokers).orderBy(brokers.position, brokers.id),
            db.select().from(products).orderBy(products.position, products.id),
            db
                .select()
                .from(productBrokers)
                .orderBy(
                    productBrokers.productId,
                    productBrokers.position,
                    productBrokers.brokerId
                ),
            db.select().from(phases),
        ]);
    return assembleFirm({
        firm: row,
        brands: brandRows,
        brokers: brokerRows,
        products: productRows,
        productBrokers: pbRows,
        phases: phaseRows,
    });
}

export async function loadLiveFirm(db: Db): Promise<FirmConfig> {
    const rows = await db.select({ id: firms.id }).from(firms);
    if (rows.length !== 1) {
        throw new Error(`expected 1 firm, got ${rows.length}`);
    }
    return loadFirm(db, rows[0].id);
}

export async function usedIds(
    db: Db
): Promise<{ products: string[]; brokers: string[] }> {
    const [acc, pay] = await Promise.all([
        db
            .select({
                productId: tradingAccounts.productId,
                brokerId: tradingAccounts.brokerId,
            })
            .from(tradingAccounts),
        db
            .select({
                productId: payments.productId,
                brokerId: payments.brokerId,
            })
            .from(payments),
    ]);
    return {
        products: [...new Set([...acc, ...pay].map((r) => r.productId))],
        brokers: [...new Set([...acc, ...pay].map((r) => r.brokerId))],
    };
}

function brokerValues(br: BrokerWrite) {
    return {
        name: br.name,
        bridgeProvider: br.bridge.provider,
        bridgeUrl: br.bridge.url ?? null,
    };
}

function productValues(p: ProductWrite) {
    return {
        name: p.name,
        brandId: p.brandId,
        payoutSplit: p.payout?.split ?? null,
        payoutMode: p.payout?.mode ?? null,
        payoutOnUncoverable: p.payout?.onUncoverable ?? null,
        affiliateRate: p.affiliate?.rate ?? null,
    };
}

type SeedKeys = Map<
    string,
    { ingestKey: string | null; bridgeKey: string | null }
>;

export function seedKeys(seed: FirmSeed): SeedKeys {
    const out: SeedKeys = new Map();
    for (const br of seed.brokers) {
        if (!(br.ingestKey || br.bridgeKey)) {
            continue;
        }
        if (br.ingestKey && !br.ingestKey.startsWith(ingestKeyPrefix)) {
            log.warn(
                { brokerId: br.id },
                `seed ingest key is not ${ingestKeyPrefix}-prefixed; use only for dev`
            );
        }
        out.set(br.id, {
            ingestKey: br.ingestKey ?? null,
            bridgeKey: br.bridgeKey ?? null,
        });
    }
    return out;
}

/** Upserts each Broker in order; returns their ids in `cfg.brokers` order. */
async function upsertBrokers(
    tx: Tx,
    list: FirmConfigWrite["brokers"],
    existing: Set<string>
): Promise<string[]> {
    const ids: string[] = [];
    for (const [position, br] of list.entries()) {
        const row = { ...brokerValues(br), position };
        if (br.id && existing.has(br.id)) {
            // biome-ignore lint/performance/noAwaitInLoops: one transaction connection; ids must stay in config order
            await tx.update(brokers).set(row).where(eq(brokers.id, br.id));
            ids.push(br.id);
        } else if (br.id) {
            await tx.insert(brokers).values({ id: br.id, ...row });
            ids.push(br.id);
        } else {
            const [inserted] = await tx
                .insert(brokers)
                .values(row)
                .returning({ id: brokers.id });
            if (!inserted) {
                throw new Error("broker insert returned no id");
            }
            ids.push(inserted.id);
        }
    }
    return ids;
}

/** Upserts each Product in order; returns their ids in `cfg.products` order. */
async function upsertProducts(
    tx: Tx,
    list: FirmConfigWrite["products"],
    existing: Set<string>
): Promise<string[]> {
    const ids: string[] = [];
    for (const [position, p] of list.entries()) {
        const row = { ...productValues(p), position };
        if (p.id && existing.has(p.id)) {
            // biome-ignore lint/performance/noAwaitInLoops: one transaction connection; ids must stay in config order
            await tx.update(products).set(row).where(eq(products.id, p.id));
            ids.push(p.id);
        } else if (p.id) {
            await tx.insert(products).values({ id: p.id, ...row });
            ids.push(p.id);
        } else {
            const [inserted] = await tx
                .insert(products)
                .values(row)
                .returning({ id: products.id });
            if (!inserted) {
                throw new Error("product insert returned no id");
            }
            ids.push(inserted.id);
        }
    }
    return ids;
}

export async function replaceFirm(
    db: Db,
    cfg: FirmConfigWrite,
    keys: SeedKeys = new Map()
): Promise<void> {
    const { onUncoverable, ...payoutSettings } = cfg.payout;
    await db.transaction(async (tx) => {
        await tx
            .insert(firms)
            .values({
                id: cfg.id,
                name: cfg.name,
                dailyCloseTz: cfg.dailyClose.tz,
                dailyCloseTime: cfg.dailyClose.time,
                modulesAffiliates: cfg.modules.affiliates,
                modulesKyc: cfg.modules.kyc.enabled,
                modulesKycGate: cfg.modules.kyc.gate,
                modulesKycProvider: cfg.modules.kyc.provider,
                checkoutProvider: cfg.checkout.provider,
                checkoutCurrency: cfg.checkout.currency,
                payoutOnUncoverable: onUncoverable,
                payoutSettings,
                affiliatesRate: cfg.affiliates.rate,
                affiliatesCookieDays: cfg.affiliates.cookieDays,
                affiliatesWindowMonths: cfg.affiliates.windowMonths,
            })
            .onConflictDoUpdate({
                target: firms.id,
                set: {
                    name: cfg.name,
                    dailyCloseTz: cfg.dailyClose.tz,
                    dailyCloseTime: cfg.dailyClose.time,
                    modulesAffiliates: cfg.modules.affiliates,
                    modulesKyc: cfg.modules.kyc.enabled,
                    modulesKycGate: cfg.modules.kyc.gate,
                    modulesKycProvider: cfg.modules.kyc.provider,
                    checkoutProvider: cfg.checkout.provider,
                    checkoutCurrency: cfg.checkout.currency,
                    payoutOnUncoverable: onUncoverable,
                    payoutSettings,
                    affiliatesRate: cfg.affiliates.rate,
                    affiliatesCookieDays: cfg.affiliates.cookieDays,
                    affiliatesWindowMonths: cfg.affiliates.windowMonths,
                },
            });
        for (const [position, b] of cfg.brands.entries()) {
            const { id, name, hosts, listed, ...look } = b;
            const row = { position, name, hosts, listed, brand: look };
            // biome-ignore lint/performance/noAwaitInLoops: one transaction connection runs one query at a time
            await tx
                .insert(brands)
                .values({ id, ...row })
                .onConflictDoUpdate({ target: brands.id, set: row });
        }
        const existingBrokers = new Set(
            (await tx.select({ id: brokers.id }).from(brokers)).map((r) => r.id)
        );
        const existingProducts = new Set(
            (await tx.select({ id: products.id }).from(products)).map(
                (r) => r.id
            )
        );
        const keepBrokerIds = await upsertBrokers(
            tx,
            cfg.brokers,
            existingBrokers
        );
        for (const [id, k] of keys) {
            // biome-ignore lint/performance/noAwaitInLoops: one transaction connection runs one query at a time
            await tx
                .update(brokers)
                .set({ bridgeKey: k.bridgeKey })
                .where(eq(brokers.id, id));
            if (k.ingestKey) {
                await putIngestKey(tx, id, k.ingestKey);
            }
        }
        const keepProductIds = await upsertProducts(
            tx,
            cfg.products,
            existingProducts
        );
        // biome-ignore lint/suspicious/noDrizzleDeleteWithoutWhere: full rebuild of phases from cfg inside the transaction
        await tx.delete(phases);
        // biome-ignore lint/suspicious/noDrizzleDeleteWithoutWhere: full rebuild of product-Broker links from cfg inside the transaction
        await tx.delete(productBrokers);
        await tx
            .delete(products)
            .where(notInArray(products.id, keepProductIds));
        await tx.delete(brokers).where(notInArray(brokers.id, keepBrokerIds));
        // After products: a Brand still named by a product cannot go (FK).
        await tx.delete(brands).where(
            notInArray(
                brands.id,
                cfg.brands.map((b) => b.id)
            )
        );
        // A removed Broker's Ingest key stops working with it.
        await tx
            .delete(apikey)
            .where(notInArray(apikey.referenceId, keepBrokerIds));
        const pb = cfg.products.flatMap((p, i) =>
            p.brokers.map((brokerId, position) => ({
                productId: keepProductIds[i] ?? "",
                brokerId,
                position,
            }))
        );
        if (pb.length) {
            await tx.insert(productBrokers).values(pb);
        }
        await tx.insert(phases).values(
            cfg.products.flatMap((p, i) =>
                p.phases.map((ph, idx) => ({
                    productId: keepProductIds[i] ?? "",
                    idx,
                    name: ph.name,
                    kind: ph.kind,
                    balance: ph.balance,
                    fee: ph.fee ?? null,
                    profitTarget: ph.ruleset.profitTarget,
                    maxDrawdown: ph.ruleset.maxDrawdown,
                    dailyDrawdown: ph.ruleset.dailyDrawdown,
                    minTradingDays: ph.ruleset.minTradingDays,
                    maxWarnings: ph.ruleset.maxWarnings ?? null,
                    consistency: ph.ruleset.consistency ?? null,
                    weekend: ph.ruleset.weekend ?? null,
                    maxLot: ph.ruleset.maxLot ?? null,
                }))
            )
        );
        await tx.execute(sql`notify firm_config`);
    });
}

export async function ensureFirm(
    db: Db,
    fromEnv?: string
): Promise<FirmConfig> {
    const rows = await db.select({ id: firms.id }).from(firms);
    if (rows.length > 1) {
        throw new Error(`expected 1 firm, got ${rows.length}`);
    }
    const seed: FirmSeed = firmSeedInput.parse(
        upgradeFirmInput(
            JSON.parse(
                readFileSync(defaultFirmPath(fromEnv), "utf8")
            ) as unknown
        )
    );
    if (rows.length === 1) {
        const [product] = await db
            .select({ id: products.id })
            .from(products)
            .limit(1);
        if (product) {
            return loadFirm(db, rows[0].id);
        }
    }
    const { brokers: seedBrokers, checkoutCredentials, ...rest } = seed;
    if (checkoutCredentials?.stripe) {
        await putCheckoutCredentials(db, "stripe", checkoutCredentials.stripe);
    }
    // A seed without an id gets a CUID2; an existing firm keeps its id.
    const id = rows[0]?.id ?? seed.id ?? createId();
    await replaceFirm(
        db,
        {
            ...rest,
            id,
            brokers: seedBrokers.map(
                ({ ingestKey: _i, bridgeKey: _b, ...br }) => br
            ),
        },
        seedKeys(seed)
    );
    return loadFirm(db, id);
}
