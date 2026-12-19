import { requestPayoutBodySchema } from "@propfirmcore/contracts/payouts";
import { z } from "zod";

/**
 * The payout form: the API body, but the trader types major units (12.34).
 * Convert with `toMinor` before sending.
 */
export const requestPayoutFormSchema = requestPayoutBodySchema.extend({
    amount: z.coerce.number().positive("Enter an amount above zero"),
    // "" is the "firm pays by hand" choice.
    destinationId: z
        .string()
        .optional()
        .transform((v) => v || undefined),
});

/** Value of the "no destination" option in the destination select. */
export const noDestination = "";
