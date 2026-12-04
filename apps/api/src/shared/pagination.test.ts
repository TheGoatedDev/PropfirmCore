import { describe, expect, it } from "vitest";
import { afterCursor, toPage } from "./pagination.ts";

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
});
