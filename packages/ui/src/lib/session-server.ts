type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Server side: the visitor's session for the sign-in guard. Forwards only
 * the cookie; a missing cookie, a slow API or any failure means signed out.
 */
export async function fetchServerSession<T>({
    url,
    cookie,
    fetch = globalThis.fetch,
    timeoutMs = 2000,
}: {
    url: string;
    cookie: string | undefined;
    fetch?: Fetch;
    timeoutMs?: number;
}): Promise<T | null> {
    if (!cookie) {
        return null;
    }
    try {
        const res = await fetch(`${url}/v1/auth/me`, {
            headers: { cookie },
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) {
            return null;
        }
        return (await res.json()) as T;
    } catch {
        return null;
    }
}
