interface Operation {
    description?: string;
    operationId?: string;
    requestBody?: unknown;
    responses?: Record<string, unknown>;
    summary?: string;
    tags?: string[];
}
type PathItem = Record<string, unknown>;

interface Spec {
    components?: {
        schemas?: Record<string, unknown>;
        securitySchemes?: Record<string, unknown>;
    };
    paths?: Record<string, PathItem>;
    tags?: { name: string; description?: string }[];
}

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
    affiliates: "Affiliates",
} as const;

const tagMeta: Record<string, string> = {
    [tags.firm]: "Live Firm config. Admin only, except the public brand.",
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
    [tags.kyc]:
        "KYC: traders verify with the Firm's provider; admins override and set provider keys.",
    [tags.users]: "Users: list, create, ban, and set Role.",
    [tags.roles]:
        "Roles: builtin and custom Permission sets. Staff grant only what they hold.",
    [tags.stats]: "Admin home figures: counts, money totals, daily activity.",
    [tags.affiliates]:
        "Affiliates: referral codes, Commission, adjustments and Commission payouts.",
};

const problemContent = {
    "application/problem+json": {
        schema: { $ref: "#/components/schemas/Problem" },
    },
};
const problemRef = (description: string) => ({
    description,
    content: problemContent,
});

// Better Auth endpoints we mount but no client calls.
const hiddenAuthPaths = new Set(["/auth/ok", "/auth/error"]);
const pathVerbs = new Set([
    "sign",
    "revoke",
    "verify",
    "delete",
    "unlink",
    "refresh",
    "get",
    "list",
    "update",
    "change",
    "reset",
    "request",
    "send",
    "link",
]);

const authPrefix = /^\/auth/u;

/** camelCase verbNoun from method + path: POST /revoke-session → revokeSession. */
export function deriveOperationId(method: string, path: string): string {
    const words = path
        .replace(authPrefix, "")
        .split("/")
        .filter((s) => s && !s.startsWith("{"))
        .flatMap((s) => s.split("-"));
    if (!pathVerbs.has(words[0] ?? "")) {
        words.unshift(method === "get" ? "get" : "submit");
    }
    return words
        .map((w, i) => (i ? w[0]?.toUpperCase() + w.slice(1) : w))
        .join("");
}

/** Better Auth's operations, made to follow api-standards. */
function retagAuthPath(path: string, item: PathItem, tag: string): PathItem {
    const next: PathItem = { ...item };
    for (const [key, value] of Object.entries(item)) {
        if (!(httpMethods.has(key) && value) || typeof value !== "object") {
            continue;
        }
        const op = value as Operation;
        const operationId = op.operationId ?? deriveOperationId(key, path);
        // betterAuthProblem answers every error as problem+json.
        const responses = Object.fromEntries(
            Object.entries(op.responses ?? {}).map(([code, r]) => [
                code,
                Number(code) >= 400
                    ? problemRef(
                          (r as { description?: string }).description ??
                              "Error."
                      )
                    : r,
            ])
        );
        next[key] = {
            ...op,
            operationId,
            summary: op.summary ?? op.description ?? operationId,
            tags: [tag],
            responses,
        };
    }
    return next;
}

/**
 * Errors middleware can return on any route, documented once here: 406
 * (Accept), 504 (request timeout), 415 (body media type), 422
 * (validation), and 409/422 from Idempotency-Key on a POST.
 */
export function withCrossCuttingErrors(
    paths: Record<string, PathItem>
): Record<string, PathItem> {
    const out: Record<string, PathItem> = {};
    for (const [path, item] of Object.entries(paths)) {
        const next: PathItem = { ...item };
        for (const [key, value] of Object.entries(item)) {
            if (!(httpMethods.has(key) && value) || typeof value !== "object") {
                continue;
            }
            const op = value as Operation;
            const add: Record<string, unknown> = {
                406: problemRef("Accept rules out JSON."),
                504: problemRef(
                    "The request ran past the server's time limit. Retry with the same Idempotency-Key."
                ),
            };
            if (op.requestBody) {
                add[415] = problemRef(
                    "The body's Content-Type is not one this route takes."
                );
                add[422] = problemRef(
                    "The request failed validation. See errors[] for each field."
                );
            }
            if (key === "post" && !path.startsWith("/auth/")) {
                add[409] = problemRef(
                    "A request with this Idempotency-Key is still running, or the state does not allow this."
                );
                add[422] = problemRef(
                    "The request failed validation, or this Idempotency-Key was used for a different request."
                );
            }
            next[key] = { ...op, responses: { ...add, ...op.responses } };
        }
        out[path] = next;
    }
    return out;
}

function tagsUsed(paths: Record<string, PathItem>): string[] {
    const names = new Set<string>();
    for (const item of Object.values(paths)) {
        for (const [key, value] of Object.entries(item)) {
            if (!(httpMethods.has(key) && value) || typeof value !== "object") {
                continue;
            }
            for (const tag of (value as Operation).tags ?? []) {
                names.add(tag);
            }
        }
    }
    return [...names];
}

export function describeTags(
    paths: Record<string, PathItem>
): { name: string; description: string }[] {
    return tagsUsed(paths).map((name) => ({
        name,
        description: tagMeta[name] ?? `${name} endpoints.`,
    }));
}

export async function withAuthOpenAPI(
    spec: Spec,
    auth: { api: { generateOpenAPISchema?: (arg?: unknown) => Promise<Spec> } }
): Promise<Spec> {
    const generate = auth.api.generateOpenAPISchema;
    if (!generate) {
        const paths = withCrossCuttingErrors(spec.paths ?? {});
        return { ...spec, paths, tags: describeTags(paths) };
    }
    const authSpec = await generate({});
    const merged = { ...spec.paths };
    for (const [path, item] of Object.entries(authSpec.paths ?? {})) {
        const prefixed = path.startsWith("/auth") ? path : `/auth${path}`;
        if (
            hiddenAuthPaths.has(prefixed) ||
            prefixed.startsWith("/auth/api-key/")
        ) {
            continue;
        }
        merged[prefixed] = retagAuthPath(prefixed, item, tags.authentication);
    }
    const paths = withCrossCuttingErrors(merged);
    return {
        ...spec,
        paths,
        components: {
            ...authSpec.components,
            ...spec.components,
            schemas: {
                // The apiKey plugin's table is internal: its routes are not mounted.
                ...Object.fromEntries(
                    Object.entries(authSpec.components?.schemas ?? {}).filter(
                        ([name]) => name !== "Apikey"
                    )
                ),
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
