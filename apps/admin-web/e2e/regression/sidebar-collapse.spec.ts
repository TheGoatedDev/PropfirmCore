import { expect, test } from "@playwright/test";
import { adminUrl } from "@propfirmcore/test-utils/ports";

const SR_ONLY = /\bsr-only\b/u;

async function signInAdmin(page: import("@playwright/test").Page) {
    await page.goto(`${adminUrl}/signin`);
    await page.getByTestId("sign-in-email").fill("admin@example.com");
    await page.getByTestId("sign-in-password").fill("changeme");
    await page.getByTestId("sign-in-submit").click();
    await expect(page.getByTestId("home-heading")).toBeVisible();
}

test("nav marks the current path", async ({ page }) => {
    await signInAdmin(page);
    await expect(page.getByTestId("nav-home")).toHaveAttribute(
        "aria-current",
        "page"
    );
    await expect(page.getByTestId("nav-firm")).not.toHaveAttribute(
        "aria-current",
        "page"
    );

    await page.getByTestId("nav-firm").click();
    await expect(page.getByTestId("firm-heading")).toBeVisible();
    await expect(page.getByTestId("nav-firm")).toHaveAttribute(
        "aria-current",
        "page"
    );
    await expect(page.getByTestId("nav-home")).not.toHaveAttribute(
        "aria-current",
        "page"
    );

    await page.getByTestId("nav-brokers").click();
    await page.getByTestId("add-broker").click();
    await expect(page.getByTestId("broker-name")).toBeVisible();
    await expect(page.getByTestId("nav-brokers")).toHaveAttribute(
        "aria-current",
        "page"
    );
});

test("sidebar collapse keeps icon rail and nav works", async ({ page }) => {
    await signInAdmin(page);
    const navLabel = page
        .getByTestId("nav-trading-accounts")
        .getByText("Trading accounts");
    await expect(navLabel).toBeVisible();

    await page.getByTestId("sidebar-toggle").click();
    await expect(page.getByTestId("sidebar-toggle")).toHaveAttribute(
        "aria-expanded",
        "false"
    );
    await expect(navLabel).toHaveClass(SR_ONLY);
    await expect(page.getByTestId("nav-trading-accounts")).toBeVisible();

    await page.getByTestId("nav-firm").click();
    await expect(page.getByTestId("firm-heading")).toBeVisible();

    await page.getByTestId("sidebar-toggle").click();
    await expect(navLabel).toBeVisible();
    await expect(navLabel).not.toHaveClass(SR_ONLY);
});
