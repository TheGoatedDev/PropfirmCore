const drains: (() => Promise<unknown>)[] = [];

/** Stop taking work before the SDK flushes on SIGTERM (instrumentation.ts). */
export function onShutdown(drain: () => Promise<unknown>): void {
    drains.push(drain);
}

/** Run every drain, in registration order reversed (last opened, first closed). */
export async function drainAll(): Promise<void> {
    for (const d of drains.reverse()) {
        // biome-ignore lint/performance/noAwaitInLoops: drains close in reverse order, one after another
        await d().catch(() => undefined);
    }
}
