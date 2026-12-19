import { client, ResponseError } from "./gen/.kubb/client.ts";
import type { Problem } from "./gen/types/Problem.ts";

export * from "./gen/index.ts";

/**
 * Links a call to the client's analytics session (PostHog), so the server's
 * wide event can be found from a session replay and back.
 */
export interface ClientLink {
    /** A failed call, with the X-Request-Id of its response (the trace). */
    captureError: (error: unknown, requestId: string | undefined) => void;
    distinctId: () => string | undefined;
    sessionId: () => string | undefined;
}

/** Points the shared client at the API and tags every call with the app. */
export function configureApiClient(options: {
    baseURL: string;
    platform: string;
    version?: string;
    credentials?: RequestCredentials;
    link?: ClientLink;
}) {
    client.setConfig({
        baseURL: options.baseURL,
        credentials: options.credentials,
        headers: {
            "X-Client-Platform": options.platform,
            ...(options.version ? { "X-Client-Version": options.version } : {}),
        },
    });
    const { link } = options;
    if (!link) {
        return;
    }
    client.interceptors.request.use((request) => {
        const sessionId = link.sessionId();
        const distinctId = link.distinctId();
        return {
            ...request,
            headers: {
                ...request.headers,
                ...(sessionId ? { "X-PostHog-Session-ID": sessionId } : {}),
                ...(distinctId ? { "X-PostHog-Distinct-ID": distinctId } : {}),
            },
        };
    });
    client.interceptors.error.use((error) => {
        link.captureError(
            error,
            ResponseError.is(error)
                ? (error.headers.get("x-request-id") ?? undefined)
                : undefined
        );
    });
}

/** The RFC 9457 problem a failed call threw, if it was one. Branch on `code`. */
export function problemOf(error: unknown): Problem | undefined {
    if (!ResponseError.is(error)) {
        return undefined;
    }
    const data: unknown = error.data;
    if (data && typeof data === "object" && "code" in data) {
        return data as Problem;
    }
    return undefined;
}

/** Text to show for a failed call: `detail`, then `title`, then `message`. */
export function errorMessage(error: unknown, fallback: string): string {
    const body: unknown = ResponseError.is(error) ? error.data : error;
    if (body && typeof body === "object") {
        if ("detail" in body && body.detail) {
            return String(body.detail);
        }
        if ("title" in body && body.title) {
            return String(body.title);
        }
        if ("message" in body && body.message) {
            return String(body.message);
        }
    }
    return fallback;
}

/** Matches cached queries whose generated key starts with `url`. */
export function byUrl(url: string) {
    return ({ queryKey }: { queryKey: readonly unknown[] }) => {
        const [head] = queryKey;
        return (
            typeof head === "object" &&
            head !== null &&
            "url" in head &&
            typeof head.url === "string" &&
            (head.url === url || head.url.startsWith(`${url}/`))
        );
    };
}

interface Page<T> {
    data: T[];
    nextCursor: string | null;
}

/** Every row of a cursor-paginated list, following nextCursor. */
export async function fetchAll<T>(
    page: (cursor: string | undefined) => Promise<Page<T>>
): Promise<T[]> {
    const rows: T[] = [];
    let cursor: string | undefined;
    do {
        // biome-ignore lint/performance/noAwaitInLoops: each page's cursor comes from the one before
        const next = await page(cursor);
        rows.push(...next.data);
        cursor = next.nextCursor ?? undefined;
    } while (cursor);
    return rows;
}
