import { describe, expect, it } from "vitest";
import { buttonVariants } from "./button.tsx";

describe("buttonVariants", () => {
    // A Link styled as a button gets no cn(); the base border-transparent must not win.
    it("drops the base border colour for outline", () => {
        const classes = buttonVariants({ variant: "outline" }).split(" ");
        expect(classes).toContain("border-border");
        expect(classes).not.toContain("border-transparent");
    });
});
