// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Table, TableBody, TableCell, TableRow } from "./table";

function sized(scrollWidth: number, clientWidth: number) {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(
        scrollWidth
    );
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(
        clientWidth
    );
}

function renderTable() {
    render(
        <Table aria-label="Ledger">
            <TableBody>
                <TableRow>
                    <TableCell>Row</TableCell>
                </TableRow>
            </TableBody>
        </Table>
    );
}

describe("Table", () => {
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    it("lets the keyboard scroll a table wider than its box", () => {
        sized(600, 300);
        renderTable();
        const region = screen.getByRole("region", { name: "Ledger" });
        expect(region.getAttribute("tabindex")).toBe("0");
    });

    it("adds no tab stop when the table fits", () => {
        sized(300, 300);
        renderTable();
        expect(screen.queryByRole("region")).toBeNull();
        expect(
            document
                .querySelector('[data-slot="table-container"]')
                ?.hasAttribute("tabindex")
        ).toBe(false);
    });
});
