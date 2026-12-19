import { expect, test } from "@playwright/test";
import { adminUrl, traderUrl } from "@propfirmcore/test-utils/ports";

const ACCOUNT_URL = /\/trading-accounts\/[^/]+$/u;

test("the return page waits for the payment, then links the account", async ({
    browser,
}) => {
    const trader = await browser.newPage();
    await trader.goto(`${traderUrl}/signup`);
    await trader.getByTestId("sign-up-name").fill("Returning");
    await trader
        .getByTestId("sign-up-email")
        .fill(`r${crypto.randomUUID()}@example.com`);
    await trader.getByTestId("sign-up-password").fill("password12");
    await trader.getByTestId("sign-up-submit").click();
    await trader.getByTestId("product-buy-50k").click();
    const paymentId =
        (await trader.getByTestId("payment-id").textContent())
            ?.replace("Payment ID:", "")
            .trim() ?? "";

    await trader.getByTestId("payment-status-link").click();
    const page = trader.getByTestId("checkout-return");
    await expect(page).toHaveAttribute("data-status", "pending");
    await expect(page).toContainText("Waiting for your payment");

    const admin = await browser.newPage();
    await admin.goto(`${adminUrl}/signin`);
    await admin.getByTestId("sign-in-email").fill("admin@example.com");
    await admin.getByTestId("sign-in-password").fill("changeme");
    await admin.getByTestId("sign-in-submit").click();
    await expect(admin.getByTestId("home-heading")).toBeVisible();
    await admin.getByTestId("nav-payments").click();
    await expect(
        admin.getByRole("navigation", { name: "breadcrumb" })
    ).toContainText("Payments");
    await admin.getByTestId("table-filter").fill(paymentId);
    await admin.getByTestId(`payment-complete-${paymentId}`).click();
    await admin.getByTestId("confirm-dialog-confirm").click();

    // No reload: the page polls until the payment settles.
    await expect(page).toHaveAttribute("data-status", "paid");
    await trader.getByTestId("checkout-return-account").click();
    await expect(trader).toHaveURL(ACCOUNT_URL);
});

test("the return page says so when the payment is unknown", async ({
    page,
}) => {
    await page.goto(`${traderUrl}/signup`);
    await page.getByTestId("sign-up-name").fill("Lost");
    await page
        .getByTestId("sign-up-email")
        .fill(`l${crypto.randomUUID()}@example.com`);
    await page.getByTestId("sign-up-password").fill("password12");
    await page.getByTestId("sign-up-submit").click();
    await expect(page.getByTestId("products-heading")).toBeVisible();
    await page.goto(`${traderUrl}/checkout/return?payment=nope`);
    await expect(page.getByTestId("checkout-return-error")).toBeVisible();
});
