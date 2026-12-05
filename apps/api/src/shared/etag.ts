import { createHash } from "node:crypto";
import { z } from "@hono/zod-openapi";
import { httpDesc } from "./http.ts";
import { Problem } from "./problem.ts";

/** A strong ETag over the JSON a GET returns. */
export function etagOf(body: unknown): string {
    const hash = createHash("sha256")
        .update(JSON.stringify(body))
        .digest("hex");
    return `"${hash.slice(0, 32)}"`;
}

/** 428 without If-Match, 412 when it is not the current ETag. */
export function requireIfMatch(ifMatch: string | undefined, current: string) {
    if (!ifMatch) {
        throw new Problem(
            428,
            "precondition_required",
            httpDesc.preconditionRequired,
        );
    }
    const tags = ifMatch.split(",").map((t) => t.trim());
    if (!tags.includes("*") && !tags.includes(current)) {
        throw new Problem(
            412,
            "precondition_failed",
            httpDesc.preconditionFailed,
        );
    }
}

export const ifMatchHeaderSchema = z.object({
    "if-match": z.string().optional().openapi({
        description: "The ETag from the last GET. Required.",
        example: '"3f2a9c0e5b7d41a8"',
    }),
});

export const etagHeader = {
    ETag: {
        description: "Version of this resource; send it back as If-Match.",
        schema: { type: "string" as const },
    },
};
