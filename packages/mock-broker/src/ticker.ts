/** Runs `tick` at most once at a time; a failure goes to `onError`, never out as a rejection. */
export function makeTicker(
    tick: () => Promise<void>,
    onError: (err: unknown) => void
): () => Promise<void> {
    let running = false;
    return async () => {
        if (running) {
            return;
        }
        running = true;
        try {
            await tick();
        } catch (err) {
            onError(err);
        } finally {
            running = false;
        }
    };
}
