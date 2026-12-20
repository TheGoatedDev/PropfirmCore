import { createHash } from "node:crypto";
import type { SendError } from "@/modules/payouts/domain/payout-rail.port.ts";

export const railTimeoutMs = 10_000;

/** A clear no from the rail (4xx other than 408 and 429): the attempt failed. */
export function refusedStatus(status: number): boolean {
    return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/** Maps a non-2xx response to refused or unknown. */
export async function sendErrorOf(res: Response): Promise<SendError> {
    const text = (await res.text().catch(() => "")).slice(0, 300);
    return {
        kind: refusedStatus(res.status) ? "refused" : "unknown",
        detail: `${res.status} ${text}`.trim(),
    };
}

/** A network error or timeout: the rail may or may not have it. */
export function unknownError(cause: unknown): SendError {
    return {
        kind: "unknown",
        detail: cause instanceof Error ? cause.message : String(cause),
    };
}

/** A v4-shaped UUID that is the same for the same seed, for rail idempotency keys. */
export function stableUuid(seed: string): string {
    const h = createHash("sha256").update(seed).digest("hex");
    const v = "89ab"[Number.parseInt(h[16] ?? "0", 16) % 4];
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${v}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
