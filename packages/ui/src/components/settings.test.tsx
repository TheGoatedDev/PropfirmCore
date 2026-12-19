// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SaveBar } from "./settings";

afterEach(cleanup);

describe("SaveBar", () => {
    it("disables save and hides discard while clean", () => {
        render(
            <SaveBar
                dirty={false}
                saving={false}
                onDiscard={() => {}}
                testId="save"
            />,
        );

        expect(screen.getByText("All changes saved")).toBeTruthy();
        expect(screen.getByTestId("save").hasAttribute("disabled")).toBe(true);
        expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
    });

    it("enables save and offers discard once dirty", async () => {
        const onDiscard = vi.fn();
        render(
            <SaveBar
                dirty
                saving={false}
                onDiscard={onDiscard}
                testId="save"
            />,
        );

        expect(screen.getByText("Unsaved changes")).toBeTruthy();
        expect(screen.getByTestId("save").hasAttribute("disabled")).toBe(false);
        await userEvent.click(screen.getByRole("button", { name: "Discard" }));
        expect(onDiscard).toHaveBeenCalledOnce();
    });

    it("locks both buttons while saving", () => {
        render(<SaveBar dirty saving onDiscard={() => {}} testId="save" />);

        expect(screen.getByTestId("save").textContent).toBe("Saving…");
        expect(screen.getByTestId("save").hasAttribute("disabled")).toBe(true);
        expect(
            screen
                .getByRole("button", { name: "Discard" })
                .hasAttribute("disabled"),
        ).toBe(true);
    });

    // Content scrolls under the sticky bar; a see-through bar let dark
    // content (the theme preview) drop its muted text below 4.5:1.
    it("has an opaque background so its text keeps contrast", () => {
        render(<SaveBar dirty={false} saving={false} onDiscard={() => {}} />);
        const bar = screen.getByText("All changes saved").parentElement;
        expect(bar?.className).toMatch(/(^|\s)bg-background(\s|$)/);
    });
});
