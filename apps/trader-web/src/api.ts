import { createApiClient } from "@propfirmcore/api-client";

export const api = createApiClient("/api/v1", { credentials: "include" });

export const keys = {
    me: ["me"] as const,
    products: ["products"] as const,
    accounts: ["trading-accounts"] as const,
    account: (id: string) => ["trading-accounts", id] as const,
    fills: (id: string) => ["trading-accounts", id, "fills"] as const,
    snapshots: (id: string) => ["trading-accounts", id, "snapshots"] as const,
    payouts: (id: string) => ["trading-accounts", id, "payouts"] as const,
    breaches: (id: string) => ["trading-accounts", id, "breaches"] as const,
};

export async function authPost(path: string, body?: Record<string, unknown>) {
    const res = await fetch(`/api/v1${path}`, {
        method: "POST",
        credentials: "include",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
    });
    const json: unknown = await res.json().catch(() => null);
    if (!res.ok) return { error: json };
    return { data: json };
}

/** Text for an RFC 9457 problem. Branch on `code`, show `detail`. */
export function failMsg(error: unknown, fallback: string) {
    if (error && typeof error === "object") {
        if ("detail" in error && error.detail) return String(error.detail);
        if ("title" in error && error.title) return String(error.title);
        if ("message" in error) return String(error.message);
    }
    return fallback;
}

export async function fetchMe() {
    const { data } = await api.GET("/auth/me");
    return data ?? null;
}

/** A fresh Idempotency-Key per mutation, for POSTs that move money. */
export function idempotent() {
    return { "idempotency-key": crypto.randomUUID() };
}

type Page<T> = { data: T[]; nextCursor: string | null };

/** Every row of a cursor-paginated list, following nextCursor. */
export async function fetchAll<T>(
    page: (
        cursor: string | undefined,
    ) => Promise<{ data?: Page<T>; error?: unknown }>,
): Promise<T[]> {
    const rows: T[] = [];
    let cursor: string | undefined;
    do {
        const { data, error } = await page(cursor);
        if (error || !data) throw error ?? new Error("Empty page");
        rows.push(...data.data);
        cursor = data.nextCursor ?? undefined;
    } while (cursor);
    return rows;
}
