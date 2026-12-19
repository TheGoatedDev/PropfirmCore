import type { FirmConfig } from "@propfirmcore/contracts/firm";
import type {
    DestinationKind,
    PayoutRail,
} from "@propfirmcore/contracts/payouts";
import { z } from "zod";
import type { PayoutRailAdapter } from "@/modules/payouts/domain/payout-rail.port.ts";
import { webhookRail, webhookSecretSchema } from "./webhook-rail.ts";

/** Rail adapters by id. Tests may add a `spec` rail. */
export const railAdapters: Partial<Record<string, PayoutRailAdapter>> = {
    webhook: webhookRail,
};

/** The rail the firm set for a destination kind; undefined means by hand. */
export function railFor(
    firm: FirmConfig,
    kind: DestinationKind
): PayoutRail | undefined {
    return firm.payout.rails?.[kind];
}

export function adapterOf(rail: string): PayoutRailAdapter | undefined {
    return railAdapters[rail];
}

/** The credentials each rail takes (PUT /payout-rails/{rail}/credentials). */
export const railSecretSchemas: Record<
    PayoutRail,
    z.ZodType<Record<string, string>>
> = {
    webhook: webhookSecretSchema,
    // Filled in by the Wise and USDC slices.
    wise: z.never(),
    usdc: z.never(),
};
