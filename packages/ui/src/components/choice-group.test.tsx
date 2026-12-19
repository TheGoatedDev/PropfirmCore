// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ChoiceGroup } from "./choice-group";

afterEach(cleanup);

it("gives the selected card's description stronger text on the brand tint", () => {
    // Muted text on the brand tint fell to 4.21:1; foreground/75 stays above 4.5:1 for any brand.
    render(
        <ChoiceGroup
            value="a"
            onValueChange={() => {}}
            choices={[
                { value: "a", label: "A", description: "First" },
                { value: "b", label: "B", description: "Second" },
            ]}
        />,
    );
    expect(screen.getByText("First").className).toContain(
        "group-has-data-checked:text-foreground/75",
    );
    expect(screen.getByText("First").closest("label")?.className).toContain(
        "group",
    );
});
