import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type { Db } from "@propfirmcore/db";
import type { Result } from "neverthrow";
import { err, ok, ResultAsync } from "neverthrow";
import {
    hasCheckoutCredentials,
    needsCredentials,
} from "@/modules/checkout/infrastructure/checkout-credentials.ts";
import { hasKycCredentials } from "@/modules/kyc/infrastructure/kyc-credentials.ts";
import {
    loadFirm,
    missingInUse,
    replaceFirm,
    unknownIds,
    usedIds,
} from "./firm.repo.ts";

export type ReplaceFirmError =
    | "firm_id_immutable"
    | "checkout_credentials_missing"
    | "kyc_credentials_missing"
    | {
          code: "unknown_id" | "in_use";
          detail: string;
          errors?: { path: string; message: string }[];
      };

/** Replace the live Firm config. Ids are fixed; in-use ids must stay. */
export function replaceFirmConfig(
    db: Db,
    current: FirmConfig,
    body: Parameters<typeof replaceFirm>[1]
): ResultAsync<FirmConfig, ReplaceFirmError> {
    return new ResultAsync(replace(db, current, body));
}

async function replace(
    db: Db,
    current: FirmConfig,
    body: Parameters<typeof replaceFirm>[1]
): Promise<Result<FirmConfig, ReplaceFirmError>> {
    if (body.id !== current.id) {
        return err("firm_id_immutable");
    }
    const unknown = unknownIds(body, current);
    if (unknown.length) {
        return err({
            code: "unknown_id",
            detail: `unknown id: ${unknown.join(", ")}`,
            errors: unknown.map((u) => ({
                path: u.startsWith("broker ") ? "brokers" : "products",
                message: `unknown id: ${u}`,
            })),
        });
    }
    const { provider } = body.checkout;
    if (
        provider !== current.checkout.provider &&
        needsCredentials(provider) &&
        !(await hasCheckoutCredentials(db, provider))
    ) {
        return err("checkout_credentials_missing");
    }
    const kycProvider = body.modules.kyc.provider;
    if (
        kycProvider !== current.modules.kyc.provider &&
        kycProvider !== "manual" &&
        !(await hasKycCredentials(db, kycProvider))
    ) {
        return err("kyc_credentials_missing");
    }
    const stuck = missingInUse(body, await usedIds(db));
    if (stuck.length) {
        return err({ code: "in_use", detail: `in use: ${stuck.join(", ")}` });
    }
    await replaceFirm(db, body);
    return ok(await loadFirm(db, body.id));
}
