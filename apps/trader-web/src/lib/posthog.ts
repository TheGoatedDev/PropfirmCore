import type { ClientLink } from "@propfirmcore/api-client";
import posthog from "posthog-js";

// Unset in dev and tests: PostHog stays off and nothing is sent.
// Browser only: Start also imports this module on the server.
const key =
    typeof window === "undefined"
        ? undefined
        : import.meta.env.VITE_POSTHOG_KEY;
if (key) {
    posthog.init(key, {
        api_host:
            import.meta.env.VITE_POSTHOG_HOST ?? "https://eu.i.posthog.com",
        capture_exceptions: true,
    });
}

/** Ties each API call to the PostHog session; a failed call to its trace. */
export const postHogLink: ClientLink = {
    sessionId: () => (key ? posthog.get_session_id() : undefined),
    distinctId: () => (key ? posthog.get_distinct_id() : undefined),
    captureError: (error, requestId) => {
        if (key) {
            posthog.captureException(error, { request_id: requestId });
        }
    },
};

/** The build's commit SHA, sent as X-Client-Version. */
export const appVersion: string = import.meta.env.VITE_APP_VERSION ?? "dev";
