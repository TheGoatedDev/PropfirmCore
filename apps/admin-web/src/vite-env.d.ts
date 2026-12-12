/// <reference types="vite/client" />

interface ImportMetaEnv {
    readonly VITE_POSTHOG_KEY?: string;
    readonly VITE_POSTHOG_HOST?: string;
    /** Commit SHA of this build, sent as X-Client-Version. */
    readonly VITE_APP_VERSION?: string;
}
