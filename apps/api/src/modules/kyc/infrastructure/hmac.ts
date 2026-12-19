import { createHmac, timingSafeEqual } from "node:crypto";

export function hmacHex(
    alg: "sha256" | "sha512",
    secret: string,
    data: string
): string {
    return createHmac(alg, secret).update(data, "utf8").digest("hex");
}

/** Constant-time compare of two hex digests; false for any malformed input. */
export function sameHex(expected: string, given: string | null): boolean {
    if (!given || given.length !== expected.length) {
        return false;
    }
    return timingSafeEqual(
        Buffer.from(expected, "utf8"),
        Buffer.from(given.toLowerCase(), "utf8")
    );
}
