// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrandingForm } from "./branding-form.tsx";

const CONTRAST_ERROR = /on background is .* in light mode; needs 3:1/u;
const MUTED_CONTRAST_ERROR =
    /muted-foreground on background is .* in light mode/u;

// useCan reads the router context; this form test has no router.
vi.mock("@/hooks/use-access.ts", () => ({ useCan: () => () => true }));

afterEach(cleanup);

function renderForm(onSave = vi.fn()) {
    render(
        <BrandingForm
            brand={{ supportEmail: "help@acme.test", defaultMode: "system" }}
            name="Acme"
            onSave={onSave}
            saving={false}
        />
    );
    return onSave;
}

describe("BrandingForm", () => {
    it("saves set fields and drops blank ones", async () => {
        const onSave = renderForm();
        // Paste, not type: one change instead of a re-render per key, so a busy CI runner stays under the timeout.
        await userEvent.click(screen.getByTestId("brand-logoUrl"));
        await userEvent.paste("https://cdn.acme.test/logo.svg");
        await userEvent.click(screen.getByTestId("brand-save"));

        expect(onSave).toHaveBeenCalledWith({
            logoUrl: "https://cdn.acme.test/logo.svg",
            supportEmail: "help@acme.test",
            defaultMode: "system",
        });
    });

    it("refuses a javascript: logo URL", async () => {
        const onSave = renderForm();
        const logo = screen.getByTestId("brand-logoUrl");
        await userEvent.click(logo);
        await userEvent.paste("javascript:alert(1)");
        await userEvent.click(screen.getByTestId("brand-save"));

        expect(
            await screen.findByText(
                "Use an https:// URL or a path starting with /"
            )
        ).toBeTruthy();
        expect(logo.getAttribute("aria-invalid")).toBe("true");
        expect(onSave).not.toHaveBeenCalled();
    });

    it("saves a brand colour and default mode", async () => {
        const onSave = renderForm();
        await userEvent.type(screen.getByTestId("brand-color"), "#e11d48");
        await userEvent.click(screen.getByTestId("choice-dark"));
        await userEvent.click(screen.getByTestId("brand-save"));

        expect(onSave).toHaveBeenCalledWith({
            supportEmail: "help@acme.test",
            color: "#e11d48",
            defaultMode: "dark",
        });
    });

    it("blocks a colour that fails contrast and says why", async () => {
        const onSave = renderForm();
        await userEvent.type(screen.getByTestId("brand-color"), "#fff59d");
        await userEvent.click(screen.getByTestId("brand-save"));

        expect(
            (await screen.findByTestId("brand-color-error")).textContent
        ).toMatch(CONTRAST_ERROR);
        expect(onSave).not.toHaveBeenCalled();
    });
});

describe("ThemeEditor", () => {
    it("previews a dark override before save, then saves it", async () => {
        const onSave = renderForm();
        await userEvent.click(screen.getByTestId("theme-mode-dark"));
        await userEvent.type(
            screen.getByTestId("token-dark-background"),
            "#101418"
        );
        const preview = screen.getByTestId("theme-preview");
        expect(preview.style.getPropertyValue("--background")).toBe("#101418");

        await userEvent.clear(screen.getByTestId("brand-radius"));
        await userEvent.type(screen.getByTestId("brand-radius"), "0.25");
        expect(preview.style.getPropertyValue("--radius")).toBe("0.25rem");

        await userEvent.click(screen.getByTestId("brand-save"));
        expect(onSave).toHaveBeenCalledWith({
            supportEmail: "help@acme.test",
            defaultMode: "system",
            radius: 0.25,
            tokens: { dark: { background: "#101418" } },
        });
    });

    it("marks a failing pair and blocks save", async () => {
        const onSave = renderForm();
        await userEvent.type(
            screen.getByTestId("token-light-muted-foreground"),
            "#dddddd"
        );
        const row = screen.getByTestId(
            "contrast-muted-foreground-on-background"
        );
        expect(row.getAttribute("data-pass")).toBe("false");
        expect(row.textContent).toContain("fails, needs 4.5:1");

        await userEvent.click(screen.getByTestId("brand-save"));
        expect(onSave).not.toHaveBeenCalled();
        expect(await screen.findByText(MUTED_CONTRAST_ERROR)).toBeTruthy();
    });
});
