import { createId } from "@paralleldrive/cuid2";
import { withEvent } from "@propfirmcore/telemetry";

/**
 * One wide event per LISTEN/NOTIFY reload run. A failed run is not retried:
 * the next NOTIFY, or the reconnect's onlisten, reloads again.
 */
export function reloadJob(
    name: string,
    fn: () => Promise<unknown>,
): Promise<void> {
    return withEvent(
        `job ${name}`,
        {
            "app.job.name": name,
            "app.job.id": createId(),
            "app.job.attempt": 1,
            "app.job.will_retry": false,
        },
        async () => {
            await fn();
        },
    ).catch(() => undefined); // recorded on the event
}
