export {};

// What @propfirmcore/test-utils/vitest-global-setup provides to int tests.
declare module "vitest" {
    export interface ProvidedContext {
        databaseUrl: string;
        mailUrl: string;
    }
}
