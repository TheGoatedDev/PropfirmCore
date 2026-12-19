import {
    createCipheriv,
    createDecipheriv,
    createHash,
    randomBytes,
} from "node:crypto";

/**
 * AES-256-GCM for data at rest (payout destinations, rail secrets).
 * Ciphertext is `v1.<keyId>.<iv>.<tag>.<data>`, base64url parts; the key id
 * lets a later change decrypt with an old key while writing with a new one.
 */
export interface DataKey {
    decrypt: (box: string) => string;
    encrypt: (plain: string) => string;
    id: string;
}

export class DataKeyError extends Error {}

export function createDataKey(base64: string): DataKey {
    const key = Buffer.from(base64, "base64");
    if (key.length !== 32) {
        throw new DataKeyError(
            "DATA_ENCRYPTION_KEY must be 32 bytes, base64 (openssl rand -base64 32)"
        );
    }
    const id = createHash("sha256").update(key).digest("hex").slice(0, 8);
    return {
        id,
        encrypt(plain) {
            const iv = randomBytes(12);
            const c = createCipheriv("aes-256-gcm", key, iv);
            c.setAAD(Buffer.from(id));
            const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
            return [
                "v1",
                id,
                iv.toString("base64url"),
                c.getAuthTag().toString("base64url"),
                data.toString("base64url"),
            ].join(".");
        },
        decrypt(box) {
            const [v, kid, iv, tag, data] = box.split(".");
            if (v !== "v1" || !(iv && tag && data)) {
                throw new DataKeyError("not a data-key box");
            }
            if (kid !== id) {
                throw new DataKeyError(`sealed with key ${kid}, have ${id}`);
            }
            const d = createDecipheriv(
                "aes-256-gcm",
                key,
                Buffer.from(iv, "base64url")
            );
            d.setAAD(Buffer.from(id));
            d.setAuthTag(Buffer.from(tag, "base64url"));
            return Buffer.concat([
                d.update(Buffer.from(data, "base64url")),
                d.final(),
            ]).toString("utf8");
        },
    };
}
