// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyProduct, ProductForm } from "./product-form.tsx";

// useCan reads the router context; this form test has no router.
vi.mock("@/hooks/use-access.ts", () => ({ useCan: () => () => true }));

afterEach(cleanup);

function renderForm(onSave = vi.fn()) {
    render(
        <ProductForm
            brands={[{ id: "main", name: "Acme" }]}
            brokers={[{ id: "b1", name: "Broker one" }]}
            onSave={onSave}
            product={emptyProduct("main")}
            saving={false}
        />
    );
    return onSave;
}

describe("ProductForm", () => {
    it("flags an empty name once the field is left", async () => {
        renderForm();
        const name = screen.getByTestId("product-name");

        await userEvent.click(name);
        await userEvent.tab();

        expect(await screen.findByText("Name is required")).toBeTruthy();
        expect(name.getAttribute("aria-invalid")).toBe("true");
    });

    it("clears the error when a name is typed", async () => {
        renderForm();
        const name = screen.getByTestId("product-name");

        await userEvent.click(name);
        await userEvent.tab();
        await screen.findByText("Name is required");
        await userEvent.type(name, "50k two-step");

        expect(screen.queryByText("Name is required")).toBeNull();
        expect(name.hasAttribute("aria-invalid")).toBe(false);
    });

    it("does not save while the name is empty", async () => {
        const onSave = renderForm();

        // Dirty the form without fixing the name so Create is enabled.
        await userEvent.click(screen.getByTestId("product-broker-b1"));
        await userEvent.click(
            screen.getByRole("button", { name: "Create product" })
        );

        expect(await screen.findByText("Name is required")).toBeTruthy();
        expect(onSave).not.toHaveBeenCalled();
    });
});
