type Operation = { tags?: string[] };
type PathItem = Record<string, unknown>;

type Spec = {
    paths?: Record<string, PathItem>;
    components?: {
        schemas?: Record<string, unknown>;
        securitySchemes?: Record<string, unknown>;
    };
    tags?: { name: string; description?: string }[];
};

const httpMethods = new Set([
    "get",
    "put",
    "post",
    "delete",
    "options",
    "head",
    "patch",
    "trace",
]);

export const openApiInfo = {
    openapi: "3.0.0",
    info: { title: "PropfirmCore", version: "0.0.0" },
    servers: [{ url: "/v1", description: "Version 1" }],
};

export const tags = {
    authentication: "Authentication",
    firm: "Firm",
    brokers: "Brokers",
    products: "Products",
    tradingAccounts: "Trading Accounts",
    payments: "Payments",
    payouts: "Payouts",
    ingest: "Ingest",
    kyc: "KYC",
    users: "Users",
    roles: "Roles",
    stats: "Stats",
} as const;

const tagMeta: Record<string, string> = {
    [tags.firm]: "Live Firm config. Admin only.",
    [tags.brokers]: "Broker credentials: Ingest and Bridge keys. Admin only.",
    [tags.authentication]:
        "Sign-up, sign-in, session, password, and linked accounts.",
    [tags.products]: "Challenge products this firm sells, including checkout.",
    [tags.tradingAccounts]:
        "Trading accounts: session access and force pass or fail.",
    [tags.payments]: "Checkout payments: status and admin complete.",
    [tags.payouts]:
        "Payouts: trader request, admin approve or reject, mark paid.",
    [tags.ingest]:
        "Push fills and equity from a broker or bridge. POST enqueues; GET the account for settled state.",
    [tags.kyc]: "KYC: admin sets verified on a User.",
    [tags.users]: "Users: list, create, ban, and set Role.",
    [tags.roles]:
        "Roles: builtin and custom Permission sets. Staff grant only what they hold.",
    [tags.stats]: "Admin home figures: counts, money totals, daily activity.",
};

function retagAuthPath(item: PathItem, tag: string): PathItem {
    const next: PathItem = { ...item };
    for (const [key, value] of Object.entries(item)) {
        if (!httpMethods.has(key) || !value || typeof value !== "object") {
            continue;
        }
        next[key] = { ...(value as Operation), tags: [tag] };
    }
    return next;
}

function tagsUsed(paths: Record<string, PathItem>): string[] {
    const names = new Set<string>();
    for (const item of Object.values(paths)) {
        for (const [key, value] of Object.entries(item)) {
            if (!httpMethods.has(key) || !value || typeof value !== "object") {
                continue;
            }
            for (const tag of (value as Operation).tags ?? []) names.add(tag);
        }
    }
    return [...names];
}

export function describeTags(
    paths: Record<string, PathItem>,
): { name: string; description: string }[] {
    return tagsUsed(paths).map((name) => ({
        name,
        description: tagMeta[name] ?? `${name} endpoints.`,
    }));
}

export async function withAuthOpenAPI(
    spec: Spec,
    auth: { api: { generateOpenAPISchema?: (arg?: unknown) => Promise<Spec> } },
): Promise<Spec> {
    const generate = auth.api.generateOpenAPISchema;
    if (!generate) {
        return { ...spec, tags: describeTags(spec.paths ?? {}) };
    }
    const authSpec = await generate({});
    const paths = { ...spec.paths };
    for (const [path, item] of Object.entries(authSpec.paths ?? {})) {
        const prefixed = path.startsWith("/auth") ? path : `/auth${path}`;
        paths[prefixed] = retagAuthPath(item, tags.authentication);
    }
    return {
        ...spec,
        paths,
        components: {
            ...authSpec.components,
            ...spec.components,
            schemas: {
                ...authSpec.components?.schemas,
                ...spec.components?.schemas,
            },
            securitySchemes: {
                ...authSpec.components?.securitySchemes,
                ...spec.components?.securitySchemes,
            },
        },
        tags: describeTags(paths),
    };
}
