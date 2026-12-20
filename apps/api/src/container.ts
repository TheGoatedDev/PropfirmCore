import type { FirmBrand } from "@propfirmcore/contracts/brand";
import { brandForHost } from "@propfirmcore/contracts/brand";
import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Db } from "@propfirmcore/db";
import type { AwilixContainer, InferCradleFromResolvers } from "awilix";
import { asFunction, asValue, createContainer, InjectionMode } from "awilix";
import { affiliatesModule } from "@/modules/affiliates/index.ts";
import type { BridgeOf, BrokerSecrets } from "@/modules/brokers/index.ts";
import { brokerSecrets, brokersModule } from "@/modules/brokers/index.ts";
import { checkoutModule } from "@/modules/checkout/index.ts";
import { firmModule } from "@/modules/firm/index.ts";
import type { IngestPublish } from "@/modules/ingest/index.ts";
import { ingestModule, noopIngestPublish } from "@/modules/ingest/index.ts";
import { kycModule } from "@/modules/kyc/index.ts";
import { payoutsModule } from "@/modules/payouts/index.ts";
import { rolesModule } from "@/modules/roles/index.ts";
import { statsModule } from "@/modules/stats/index.ts";
import { tradingAccountsModule } from "@/modules/trading-accounts/index.ts";
import { usersModule } from "@/modules/users/index.ts";
import type { Auth } from "@/shared/auth.ts";
import type { DataKey } from "@/shared/data-key.ts";
import type { Mailer } from "@/shared/mailer.ts";
import { disabledMailer } from "@/shared/mailer.ts";
import { defaultProblemBase } from "@/shared/problem.ts";

/** The live Firm config. Replaced on PUT /firm and on `firm_config` NOTIFY. */
export interface FirmHolder {
    current: FirmConfig;
}

/** What main.ts and worker.ts register: connections and process state. */
export interface Infra {
    auth: Auth;
    /** The Brand this request's host picked; the default outside a request. */
    brand: FirmBrand;
    /** Registered by the brokers module: the Bridge per Broker. */
    bridgeOf: BridgeOf;
    /** Our own web origins: the only ones allowed, with credentials. */
    corsOrigins: string[];
    /** Encrypts data at rest; null when DATA_ENCRYPTION_KEY is not set. */
    dataKey: DataKey | null;
    db: Db;
    /** The Firm config as one request or job saw it when it started. */
    firm: FirmConfig;
    firmHolder: FirmHolder;
    /** The request's host, normalized; null outside a request. */
    host: string | null;
    mailer: Mailer;
    /** Problem `type` URIs are <problemBaseUrl>/problems/<code>. */
    problemBaseUrl: string;
    publish: IngestPublish;
    /** Past this a request gets a 504 problem and `app.timeout`. */
    requestTimeoutMs: number;
    secrets: BrokerSecrets;
    /** A response that does not match its schema becomes a 500 (not in production). */
    strictResponses: boolean;
    /** Trader web origin, for links in emails. */
    traderUrl: string;
    /** Read X-Forwarded-Host: only behind our own proxy (Caddy). */
    trustProxy: boolean;
}

const modules = {
    ...affiliatesModule,
    ...brokersModule,
    ...checkoutModule,
    ...firmModule,
    ...ingestModule,
    ...kycModule,
    ...payoutsModule,
    ...rolesModule,
    ...statsModule,
    ...tradingAccountsModule,
    ...usersModule,
};

export type Cradle = Infra & InferCradleFromResolvers<typeof modules>;
export type AppContainer = AwilixContainer<Cradle>;

/** Hono env: every request runs in its own scope (`c.var.scope`). */
export interface AppEnv {
    Variables: {
        scope: AppContainer;
        /** Set by requireIngestKey: the Broker the Ingest key belongs to. */
        brokerId?: string;
    };
}

/**
 * Module services plus defaults. Callers register `db`, `auth` and
 * `firmHolder`, and override anything else.
 */
export function createAppContainer(): AppContainer {
    const container = createContainer<Cradle>({
        injectionMode: InjectionMode.PROXY,
        strict: true,
    });
    container.register({
        firm: asFunction(
            ({ firmHolder }: Cradle) => firmHolder.current
        ).scoped(),
        host: asValue<string | null>(null),
        brand: asFunction(({ firm, host }: Cradle) =>
            brandForHost(firm.brands, host)
        ).scoped(),
        trustProxy: asValue(false),
        secrets: asValue(brokerSecrets),
        publish: asValue(noopIngestPublish),
        corsOrigins: asValue<string[]>([]),
        problemBaseUrl: asValue(defaultProblemBase),
        strictResponses: asValue(true),
        dataKey: asValue<DataKey | null>(null),
        mailer: asValue(disabledMailer),
        traderUrl: asValue("http://localhost:5173"),
        // Above a bridge call's worst case: 3 attempts of 5 s plus backoff.
        requestTimeoutMs: asValue(30_000),
        ...modules,
    });
    return container;
}
