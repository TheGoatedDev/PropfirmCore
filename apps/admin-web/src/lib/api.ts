import {
    configureApiClient,
    fetchAll,
    getFirmBrand,
    getMe,
    listRoles,
} from "@propfirmcore/api-client";
import { event } from "@propfirmcore/telemetry";
import { fetchServerSession } from "@propfirmcore/ui/lib/session-server";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { appVersion, postHogLink } from "./posthog.ts";
import { apiInternalUrl } from "./server-brand.ts";

configureApiClient({
    baseURL: "/api/v1",
    platform: "admin-web",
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

type Me = Awaited<ReturnType<typeof fetchMe>>;

/** The session for the sign-in guard: the API via the cookie on the server, `/api` in the browser. */
export const loadMe = createIsomorphicFn()
    .server(async () => {
        const me = await fetchServerSession<Me>({
            url: apiInternalUrl(),
            cookie: getRequestHeader("cookie"),
        });
        event.set({ "user.id": me?.id });
        return me;
    })
    .client(fetchMe);

export async function fetchRoles() {
    return await fetchAll((cursor) => listRoles({ query: { cursor } }));
}

/** A fresh Idempotency-Key per mutation, for POSTs that move money. */
export function idempotent() {
    return { "idempotency-key": crypto.randomUUID() };
}
