// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrandingForm } from "./branding-form.tsx";

// useCan reads the router context; this form test has no router.
vi.mock("@/hooks/use-access.ts", () => ({ useCan: () => () => true }));

afterEach(cleanup);

function renderForm(onSave = vi.fn()) {
    render(
        <BrandingForm
            name="Acme"
            brand={{ supportEmail: "help@acme.test", defaultMode: "system" }}
            onSave={onSave}
            saving={false}
        />,
    );
    return onSave;
}

describe("BrandingForm", () => {
    it("saves set fields and drops blank ones", async () => {
        const onSave = renderForm();
        await userEvent.type(
            screen.getByTestId("brand-logoUrl"),
            "https://cdn.acme.test/logo.svg",
        );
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
        await userEvent.type(logo, "javascript:alert(1)");
        await userEvent.click(screen.getByTestId("brand-save"));

        expect(
            await screen.findByText(
                "Use an https:// URL or a path starting with /",
            ),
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
            (await screen.findByTestId("brand-color-error")).textContent,
        ).toMatch(/on background is .* in light mode; needs 3:1/);
        expect(onSave).not.toHaveBeenCalled();
    });
});
