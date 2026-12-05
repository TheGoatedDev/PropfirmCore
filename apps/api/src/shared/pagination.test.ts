import { describe, expect, it } from "vitest";
import { afterCursor, pageOf, toPage } from "./pagination.ts";

describe("cursor pages", () => {
    it("emits a cursor only when more rows remain", () => {
        const more = toPage([{ id: "a" }, { id: "b" }, { id: "c" }], 2, (r) => [
            r.id,
        ]);
        expect(more.data).toEqual([{ id: "a" }, { id: "b" }]);
        expect(more.nextCursor).toBeTruthy();
        expect(toPage([{ id: "a" }], 2, (r) => [r.id]).nextCursor).toBeNull();
    });

    it("rejects a cursor it did not issue", () => {
        expect(() => afterCursor([], "nope")).toThrow("cursor");
        expect(afterCursor([], undefined)).toBeUndefined();
    });

    it("pages an in-memory list by id", () => {
        const items = ["a", "b", "c"].map((id) => ({ id }));
        const first = pageOf(items, { limit: 2 }, (r) => r.id);
        expect(first.data.map((r) => r.id)).toEqual(["a", "b"]);
        const rest = pageOf(
            items,
            { limit: 2, cursor: first.nextCursor ?? "" },
            (r) => r.id,
        );
        expect(rest).toEqual({ data: [{ id: "c" }], nextCursor: null });
        const gone = Buffer.from('["x"]').toString("base64url");
        expect(() =>
            pageOf(items, { limit: 2, cursor: gone }, (r) => r.id),
        ).toThrow("cursor");
    });
});
