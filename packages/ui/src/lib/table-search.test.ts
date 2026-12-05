import { describe, expect, it } from "vitest";
import { applySearch, tableSearchSchema } from "./table-search.ts";

describe("tableSearchSchema", () => {
    it("fills defaults and drops bad values", () => {
        expect(tableSearchSchema.parse({})).toEqual({
            q: "",
            page: 1,
            pageSize: 10,
        });
        expect(tableSearchSchema.parse({ page: 0, pageSize: "x" })).toEqual({
            q: "",
            page: 1,
            pageSize: 10,
        });
    });
});

describe("applySearch", () => {
    it("stores the table's 0-based page as a 1-based URL page", () => {
        const prev = {
            q: "",
            page: 3,
            pageSize: 10,
            status: "paid" as string | undefined,
        };
        expect(applySearch(prev, { page: 0, status: null })).toEqual({
            q: "",
            page: 1,
            pageSize: 10,
            status: undefined,
        });
    });
});
