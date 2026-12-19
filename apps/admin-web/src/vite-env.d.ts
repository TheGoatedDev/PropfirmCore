/// <reference types="vite/client" />

interface ImportMetaEnv {
    /** Commit SHA of this build, sent as X-Client-Version. */
    readonly VITE_APP_VERSION?: string;
    readonly VITE_POSTHOG_HOST?: string;
    readonly VITE_POSTHOG_KEY?: string;
}
