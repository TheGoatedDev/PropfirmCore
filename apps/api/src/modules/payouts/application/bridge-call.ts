import { event } from "@propfirmcore/telemetry";
import type { Result } from "neverthrow";
import { err, ok } from "neverthrow";

/** A bridge call as a Result: a throw is recorded and becomes bridge_failed. */
export async function bridgeCall<T>(
    call: () => Promise<T>
): Promise<Result<T, "bridge_failed">> {
    try {
        return ok(await call());
    } catch (cause) {
        event.exception(cause);
        return err("bridge_failed" as const);
    }
}
