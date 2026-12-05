import { configureApiClient, getMe, listRoles } from "@propfirmcore/api-client";

configureApiClient({
    baseURL: "/api/v1",
    platform: "admin-web",
    credentials: "include",
});

export async function fetchMe() {
    const { data } = await getMe({ throwOnError: false });
    return data ?? null;
}

export async function fetchRoles() {
    return (await listRoles()).data;
}

/** A fresh Idempotency-Key per mutation, for POSTs that move money. */
export function idempotent() {
    return { "idempotency-key": crypto.randomUUID() };
}
