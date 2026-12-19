import { z } from "zod";
import { brandSchema, refineBrand } from "#/brand/index.ts";
import {
    currencyCodeSchema,
    fromMinor,
    minorUnitsSchema,
    toMinor,
} from "#/shared/index.ts";

// biome-ignore lint/style/useUnicodeRegex: Zod copies flags into the OpenAPI pattern as "/u"
const hhmm = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

const fraction = z.number().min(0).max(1);

export const onBreachModes = ["fail", "warn", "flag"] as const;
export const consistencyModes = ["bestDay", "bestTrade"] as const;

export const onBreachSchema = z.enum(onBreachModes);

/** `closeTrade` absent means the breach leaves the trade open. */
export const optionalBreachSchema = z.object({
    onBreach: onBreachSchema,
    closeTrade: z.boolean().optional(),
});

export const consistencySchema = z.object({
    mode: z.enum(consistencyModes),
    threshold: fraction,
    onBreach: onBreachSchema,
    closeTrade: z.boolean().optional(),
});

export const maxLotSchema = z.object({
    qty: z.number().positive(),
    onBreach: onBreachSchema,
    closeTrade: z.boolean().optional(),
});

export const rulesetSchema = z.object({
    profitTarget: fraction,
    maxDrawdown: fraction,
    dailyDrawdown: fraction,
    minTradingDays: z.number().int().nonnegative(),
    maxWarnings: z.number().int().positive().optional(),
    consistency: consistencySchema.optional(),
    weekend: optionalBreachSchema.optional(),
    maxLot: maxLotSchema.optional(),
});

export const phaseKinds = ["eval", "funded"] as const;

export const phaseSchema = z.object({
    name: z.string().min(1),
    kind: z.enum(phaseKinds),
    balance: z.number().positive(),
    fee: z.number().nonnegative().optional(),
    ruleset: rulesetSchema,
});

/** A phase on the wire: balance and fee in integer minor units. */
export const phaseWireSchema = phaseSchema.extend({
    balance: minorUnitsSchema.positive(),
    fee: minorUnitsSchema.nonnegative().optional(),
});

export const payoutModes = ["debitOnApprove", "freezeUntilApproved"] as const;

export const onUncoverablePolicies = ["failApprove", "autoReject"] as const;

export const onUncoverableSchema = z.enum(onUncoverablePolicies);

export const productPayoutSchema = z.object({
    split: z.number().min(0).max(1),
    mode: z.enum(payoutModes),
    onUncoverable: onUncoverableSchema.optional(),
});

export const payoutChains = [
    "base",
    "ethereum",
    "polygon",
    "arbitrum",
] as const;

export const firmPayoutSchema = z.object({
    onUncoverable: onUncoverableSchema,
    rails: z
        .object({
            bank: z.enum(["webhook", "wise"]).optional(),
            crypto: z.enum(["webhook", "usdc"]).optional(),
        })
        .optional()
        .describe(
            "Rail per destination kind. A kind without one is paid by hand."
        ),
    webhookUrl: z
        .url()
        .optional()
        .describe(
            "The firm's payer service, for the webhook rail. Sends are POSTed here; status is GET <url>/<key>."
        ),
    chain: z
        .enum(payoutChains)
        .optional()
        .describe("Chain for USDC payouts. Default base."),
    destinationHoldHours: z
        .number()
        .int()
        .min(0)
        .max(720)
        .optional()
        .describe(
            "Hours a confirmed payout destination waits before it can take payouts. Default 24."
        ),
});

export const bridgeSchema = z.object({
    provider: z.string().min(1),
    url: z.url().optional(),
});

/*
 * Cross-field checks. The schemas here stay plain wire shapes (no defaults,
 * coercion or refinements, which JSON Schema cannot carry); routes, forms and
 * the config loader attach these with `.superRefine()`.
 */

/** A webhook bridge needs a URL. */
export function refineBridge(
    val: { provider: string; url?: string },
    ctx: z.RefinementCtx,
    path: (string | number)[] = []
) {
    if (val.provider === "webhook" && !val.url) {
        ctx.addIssue({
            code: "custom",
            message: "webhook bridge requires url",
            path: [...path, "url"],
        });
    }
}

/** For a broker form: `refineBridge` on its `bridge`. */
export function refineBroker(
    val: { bridge: { provider: string; url?: string } },
    ctx: z.RefinementCtx
) {
    refineBridge(val.bridge, ctx, ["bridge"]);
}

/** A funded phase needs a payout spec, and only a funded phase may have one. */
export function refineProduct(
    val: { phases: { kind: string }[]; payout?: unknown },
    ctx: z.RefinementCtx,
    path: (string | number)[] = []
) {
    const funded = val.phases.some((p) => p.kind === "funded");
    if (funded && !val.payout) {
        ctx.addIssue({
            code: "custom",
            message: "funded phase requires payout spec",
            path: [...path, "payout"],
        });
    }
    if (!funded && val.payout) {
        ctx.addIssue({
            code: "custom",
            message: "payout spec requires a funded phase",
            path: [...path, "payout"],
        });
    }
}

function productFieldsOf<P extends z.ZodType>(phase: P) {
    return z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        brokers: z.array(z.string().min(1)).min(1),
        phases: z.array(phase).min(1),
        payout: productPayoutSchema.optional(),
    });
}

const productFields = productFieldsOf(phaseSchema);
const productWireFields = productFieldsOf(phaseWireSchema);

export const productSchema = productFields;

/** A product on the wire: phase money in minor units of the firm currency. */
export const productWireSchema = productWireFields;

/** A product as traders see it: brokers carry their display name. */
export const productViewSchema = productWireFields.extend({
    brokers: z.array(z.object({ id: z.string(), name: z.string() })),
    currency: currencyCodeSchema.describe(
        "ISO 4217 code that balances, fees and payouts are in."
    ),
});

export const productListSchema = z.object({
    data: z.array(productViewSchema),
    nextCursor: z.string().nullable(),
});

export const productWriteSchema = productFields.extend({
    id: z.string().min(1).optional(),
});

export const productWriteWireSchema = productWireFields.extend({
    id: z.string().min(1).optional(),
});

export const kycGates = ["payout", "funded"] as const;

export const kycModuleSchema = z.object({
    enabled: z.boolean(),
    gate: z.enum(kycGates),
});

export const modulesSchema = z.object({
    affiliates: z.boolean(),
    kyc: kycModuleSchema,
    multiBrand: z.boolean(),
});

export function isTimeZone(tz: string): boolean {
    try {
        // Throws a RangeError for an unknown zone.
        new Intl.DateTimeFormat("en-US", { timeZone: tz }).format();
        return true;
    } catch {
        return false;
    }
}

const isoCurrencies = new Set(Intl.supportedValuesOf("currency"));
const threeLetters = /^[a-z]{3}$/iu;

export function isCurrency(code: string): boolean {
    return threeLetters.test(code) && isoCurrencies.has(code.toUpperCase());
}

/** `tz` is an IANA zone; `refineFirmSettings` checks it is a known one. */
export const dailyCloseSchema = z.object({
    tz: z.string().min(1),
    time: hhmm,
});

/** Checkout adapters the server ships. Add here when an adapter lands. */
export const checkoutProviders = ["manual", "stripe"] as const;

/** Stripe keys: a secret or restricted key, and the endpoint's signing secret. */
export const stripeCredentialsSchema = z
    .object({
        // biome-ignore lint/style/useUnicodeRegex: Zod copies flags into the OpenAPI pattern as "/u"
        secretKey: z.string().regex(/^(?:sk|rk)_(?:test|live)_[A-Za-z0-9]+$/),
        // biome-ignore lint/style/useUnicodeRegex: Zod copies flags into the OpenAPI pattern as "/u"
        webhookSecret: z.string().regex(/^whsec_[A-Za-z0-9+/=]+$/),
    })
    .strict();
export type StripeCredentials = z.infer<typeof stripeCredentialsSchema>;

/** `currency` in either case on write; `refineFirmSettings` checks ISO 4217. */
export const checkoutSchema = z.object({
    provider: z.enum(checkoutProviders),
    // biome-ignore lint/style/useUnicodeRegex: Zod copies flags into the OpenAPI pattern as "/u"
    currency: z.string().regex(/^[A-Za-z]{3}$/),
});

export const brokerSchema = z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    bridge: bridgeSchema,
});

/** Strict: keys never travel in Firm config. Read-only flags are ignored. */
export const brokerWriteSchema = brokerSchema
    .extend({
        id: z.string().min(1).optional(),
        hasIngestKey: z.boolean().optional(),
        hasBridgeKey: z.boolean().optional(),
        bridgeDisabledAt: z.iso.datetime().nullable().optional(),
    })
    .strict();

export const brokerSeedSchema = brokerSchema.extend({
    ingestKey: z.string().min(1).optional(),
    bridgeKey: z.string().min(1).optional(),
});

/** A CUID2 for a new firm; older firms keep their slug. Fixed once made. */
export const firmIdSchema = z
    .string()
    // biome-ignore lint/style/useUnicodeRegex: Zod copies flags into the OpenAPI pattern as "/u"
    .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);

/** The name is not blank, the timezone and currency are real. */
export function refineFirmSettings(
    val: {
        name: string;
        dailyClose: { tz: string };
        checkout: { currency: string };
        payout?: {
            rails?: { bank?: string; crypto?: string };
            webhookUrl?: string;
        };
    },
    ctx: z.RefinementCtx
) {
    const rails = val.payout?.rails;
    if (
        (rails?.bank === "webhook" || rails?.crypto === "webhook") &&
        !val.payout?.webhookUrl
    ) {
        ctx.addIssue({
            code: "custom",
            message: "The webhook rail needs the payer service URL",
            path: ["payout", "webhookUrl"],
        });
    }
    if (!val.name.trim()) {
        ctx.addIssue({
            code: "custom",
            message: "Name is required",
            path: ["name"],
        });
    }
    if (!isTimeZone(val.dailyClose.tz)) {
        ctx.addIssue({
            code: "custom",
            message: "Unknown timezone",
            path: ["dailyClose", "tz"],
        });
    }
    if (!isCurrency(val.checkout.currency)) {
        ctx.addIssue({
            code: "custom",
            message: "Use a 3-letter ISO 4217 code",
            path: ["checkout", "currency"],
        });
    }
}

/** Broker ids are unique and every product names a known broker. */
export function refineBrokerRefs(
    val: {
        brokers: { id?: string }[];
        products: { brokers: string[] }[];
    },
    ctx: z.RefinementCtx
) {
    const ids = new Set<string>();
    for (const [i, b] of val.brokers.entries()) {
        if (!b.id) {
            continue;
        }
        if (ids.has(b.id)) {
            ctx.addIssue({
                code: "custom",
                message: "duplicate broker id",
                path: ["brokers", i, "id"],
            });
        }
        ids.add(b.id);
    }
    for (const [pi, p] of val.products.entries()) {
        for (const [bi, id] of p.brokers.entries()) {
            if (!ids.has(id)) {
                ctx.addIssue({
                    code: "custom",
                    message: "unknown broker",
                    path: ["products", pi, "brokers", bi],
                });
            }
        }
    }
}

/** Every check on a whole Firm config: settings, bridges, products, refs. */
export function refineFirmConfig(
    val: {
        name: string;
        dailyClose: { tz: string };
        checkout: { currency: string };
        brokers: { id?: string; bridge: { provider: string; url?: string } }[];
        products: {
            brokers: string[];
            phases: { kind: string }[];
            payout?: unknown;
        }[];
    },
    ctx: z.RefinementCtx
) {
    refineFirmSettings(val, ctx);
    for (const [i, b] of val.brokers.entries()) {
        refineBridge(b.bridge, ctx, ["brokers", i, "bridge"]);
    }
    for (const [i, p] of val.products.entries()) {
        refineProduct(p, ctx, ["products", i]);
    }
    refineBrokerRefs(val, ctx);
}

const firmFields = {
    id: firmIdSchema,
    name: z.string().min(1, "Name is required").max(80),
    dailyClose: dailyCloseSchema,
    modules: modulesSchema,
    checkout: checkoutSchema,
    payout: firmPayoutSchema,
    brand: brandSchema.superRefine(refineBrand).prefault({}),
};

/**
 * Firm settings without brokers and products, every field required. The
 * admin settings form validates against this before it saves.
 */
export const firmSettingsSchema = z.object({
    id: firmIdSchema,
    name: firmFields.name,
    dailyClose: dailyCloseSchema,
    modules: modulesSchema,
    checkout: checkoutSchema,
    payout: firmPayoutSchema,
});

export const firmConfigSchema = z.object({
    ...firmFields,
    brokers: z.array(brokerSchema).min(1),
    products: z.array(productSchema).min(1),
});

export const firmConfigWriteSchema = z.object({
    ...firmFields,
    brokers: z.array(brokerWriteSchema).min(1),
    products: z.array(productWriteSchema).min(1),
});

/** PUT /firm body: phase money in minor units of `checkout.currency`. */
export const firmConfigWriteWireSchema = z.object({
    ...firmFields,
    brokers: z.array(brokerWriteSchema).min(1),
    products: z.array(productWriteWireSchema).min(1),
});

export const brokerViewSchema = brokerSchema.extend({
    hasIngestKey: z.boolean(),
    hasBridgeKey: z.boolean(),
    bridgeDisabledAt: z.iso
        .datetime()
        .nullable()
        .describe(
            "When repeated failed deliveries disabled the bridge. Null while it works; an Admin re-enables it."
        ),
});

/** Firm config as an Admin reads it: brokers say whether keys are set. */
export const firmViewSchema = z.object({
    ...firmFields,
    brokers: z.array(brokerViewSchema).min(1),
    products: z.array(productSchema).min(1),
});

/** GET /firm on the wire: phase money in minor units of `checkout.currency`. */
export const firmViewWireSchema = z.object({
    ...firmFields,
    checkout: z.object({
        provider: z.enum(checkoutProviders),
        currency: currencyCodeSchema,
    }),
    brokers: z.array(brokerViewSchema).min(1),
    products: z.array(productWireSchema).min(1),
});

/** Seed file. Without `id`, the server makes a CUID2 for a new firm. */
export const firmSeedSchema = z.object({
    ...firmFields,
    id: firmIdSchema.optional(),
    brokers: z.array(brokerSeedSchema).min(1),
    products: z.array(productSchema).min(1),
    /** Checkout provider keys; stored on their own row, never in config. */
    checkoutCredentials: z
        .object({ stripe: stripeCredentialsSchema.optional() })
        .optional(),
});

export type OnBreach = (typeof onBreachModes)[number];
export type ConsistencyMode = (typeof consistencyModes)[number];
export type Ruleset = z.infer<typeof rulesetSchema>;
export type Phase = z.infer<typeof phaseSchema>;
export type Product = z.infer<typeof productSchema>;
export type ProductView = z.infer<typeof productViewSchema>;
export type ProductWrite = z.infer<typeof productWriteSchema>;
export type KycGate = (typeof kycGates)[number];
export type KycModule = z.infer<typeof kycModuleSchema>;
export type Modules = z.infer<typeof modulesSchema>;
export type DailyClose = z.infer<typeof dailyCloseSchema>;
export type Checkout = z.infer<typeof checkoutSchema>;
export type ProductPayout = z.infer<typeof productPayoutSchema>;
export type FirmPayout = z.infer<typeof firmPayoutSchema>;
export type Bridge = z.infer<typeof bridgeSchema>;
export type Broker = z.infer<typeof brokerSchema>;
export type BrokerWrite = z.infer<typeof brokerWriteSchema>;
export type BrokerView = z.infer<typeof brokerViewSchema>;
export type FirmView = z.infer<typeof firmViewSchema>;
export type FirmViewWire = z.infer<typeof firmViewWireSchema>;
export type FirmConfigWriteWire = z.infer<typeof firmConfigWriteWireSchema>;
export type BrokerSeed = z.infer<typeof brokerSeedSchema>;
export type FirmSeed = z.infer<typeof firmSeedSchema>;
export type PayoutMode = (typeof payoutModes)[number];
export type OnUncoverable = (typeof onUncoverablePolicies)[number];
export type FirmConfig = z.infer<typeof firmConfigSchema>;
export type FirmSettings = z.infer<typeof firmSettingsSchema>;
export type FirmConfigWrite = z.infer<typeof firmConfigWriteSchema>;

interface WithPhases {
    phases: { balance: number; fee?: number }[];
}

function mapPhaseMoney<P extends WithPhases>(
    product: P,
    f: (n: number) => number
): P {
    return {
        ...product,
        phases: product.phases.map((ph) => ({
            ...ph,
            balance: f(ph.balance),
            ...(ph.fee === undefined ? {} : { fee: f(ph.fee) }),
        })),
    };
}

/** Product phases from major units to integer minor units of `currency`. */
export function productToWire<P extends WithPhases>(
    product: P,
    currency: string
): P {
    return mapPhaseMoney(product, (n) => toMinor(n, currency));
}

/** Product phases from integer minor units of `currency` to major units. */
export function productFromWire<P extends WithPhases>(
    product: P,
    currency: string
): P {
    return mapPhaseMoney(product, (n) => fromMinor(n, currency));
}

/** Firm config phases to the wire, in its own checkout currency. */
export function firmToWire<
    F extends { checkout: { currency: string }; products: WithPhases[] },
>(firm: F): F {
    const cur = firm.checkout.currency.toUpperCase();
    return {
        ...firm,
        checkout: { ...firm.checkout, currency: cur },
        products: firm.products.map((p) => productToWire(p, cur)),
    };
}

/** Firm config phases from the wire, in its own checkout currency. */
export function firmFromWire<
    F extends { checkout: { currency: string }; products: WithPhases[] },
>(firm: F): F {
    // Either case on write; stored and sent upper case.
    const cur = firm.checkout.currency.toUpperCase();
    return {
        ...firm,
        checkout: { ...firm.checkout, currency: cur },
        products: firm.products.map((p) => productFromWire(p, cur)),
    };
}
