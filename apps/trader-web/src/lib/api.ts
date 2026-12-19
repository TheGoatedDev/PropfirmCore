import {
    configureApiClient,
    getFirmBrand,
    getMe,
} from "@propfirmcore/api-client";
import { appVersion, postHogLink } from "./posthog.ts";

configureApiClient({
    baseURL: "/api/v1",
    platform: "trader-web",
    version: appVersion,
    credentials: "include",
    link: postHogLink,
});

export function fetchBrand() {
    return getFirmBrand();
}

export async function fetchMe() {
    const { data } = await getMe({ throwOnError: false });
    return data ?? null;
}

/** A fresh Idempotency-Key per mutation, for POSTs that move money. */
export function idempotent() {
    return { "idempotency-key": crypto.randomUUID() };
}
