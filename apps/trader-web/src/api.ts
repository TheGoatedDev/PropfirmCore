import { configureApiClient, getMe } from "@propfirmcore/api-client";

configureApiClient({
    baseURL: "/api/v1",
    platform: "trader-web",
    credentials: "include",
});

export async function fetchMe() {
    const { data } = await getMe({ throwOnError: false });
    return data ?? null;
}

/** A fresh Idempotency-Key per mutation, for POSTs that move money. */
export function idempotent() {
    return { "idempotency-key": crypto.randomUUID() };
}
