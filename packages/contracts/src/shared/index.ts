import { z } from "zod";

/** `{id}` path parameter. */
export const idParamSchema = z.object({ id: z.string().min(1) });
