export interface TickerHooks {
    /** First failure of an outage. Later failures in a row stay quiet. */
    onError: (err: unknown) => void;
    /** First success after an outage. */
    onRecover?: () => void;
}

/** Runs `tick` at most once at a time; a failure goes to `onError`, never out as a rejection. */
export function makeTicker(
    tick: () => Promise<void>,
    { onError, onRecover }: TickerHooks
): () => Promise<void> {
    let running = false;
    let failing = false;
    return async () => {
        if (running) {
            return;
        }
        running = true;
        try {
            await tick();
            if (failing) {
                failing = false;
                onRecover?.();
            }
        } catch (err) {
            if (!failing) {
                failing = true;
                onError(err);
            }
        } finally {
            running = false;
        }
    };
}
