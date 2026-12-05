import { describe, expect, it } from "vitest";
import { tableRows } from "./trading-accounts-table.tsx";

const rows = [
    { id: "b", status: "failed", equity: 5 },
    { id: "a", status: "active", equity: 9 },
    { id: "c", status: "active", equity: 1 },
];

describe("tableRows", () => {
    it("sorts by id by default", () => {
        expect(tableRows(rows, { q: "" }).map((r) => r.id)).toEqual([
            "a",
            "b",
            "c",
        ]);
    });

    it("filters by status and q, sorts descending", () => {
        expect(
            tableRows(rows, {
                q: "",
                status: "active",
                sort: "equity",
                order: "desc",
            }).map((r) => r.id),
        ).toEqual(["a", "c"]);
        expect(tableRows(rows, { q: "FAIL" }).map((r) => r.id)).toEqual(["b"]);
    });
});
