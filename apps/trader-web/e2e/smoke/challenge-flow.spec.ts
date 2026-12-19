import { expect, test } from "@playwright/test";
import { adminUrl, traderUrl } from "@propfirmcore/test-utils/ports";

test("trader buys, admin completes", async ({ browser }) => {
    const email = `t${crypto.randomUUID()}@example.com`;
    const password = "password12";

    const trader = await browser.newPage();
    await trader.goto(`${traderUrl}/signup`);
    await trader.getByTestId("sign-up-name").fill("Trader");
    await trader.getByTestId("sign-up-email").fill(email);
    await trader.getByTestId("sign-up-password").fill(password);
    await trader.getByTestId("sign-up-submit").click();
    await expect(trader.getByTestId("products-heading")).toBeVisible();
    await trader.getByTestId("product-buy-50k").click();
    const payment = trader.getByTestId("payment-id");
    await expect(payment).toBeVisible();
    const paymentId = (await payment.textContent())
        ?.replace("Payment ID:", "")
        .trim();
    expect(paymentId).toBeTruthy();

    const admin = await browser.newPage();
    await admin.goto(`${adminUrl}/signin`);
    await admin.getByTestId("sign-in-email").fill("admin@example.com");
    await admin.getByTestId("sign-in-password").fill("changeme");
    await admin.getByTestId("sign-in-submit").click();
    await expect(admin.getByTestId("home-heading")).toBeVisible();
    await admin.getByTestId("nav-payments").click();
    // Routes load lazily: wait for the page before using its filter.
    await expect(
        admin.getByRole("navigation", { name: "breadcrumb" }),
    ).toContainText("Payments");
    await admin.getByTestId("table-filter").fill(paymentId ?? "");
    const completed = admin.waitForResponse(
        (r) => r.url().includes("/complete") && r.ok(),
    );
    await admin.getByTestId(`payment-complete-${paymentId}`).click();
    await admin.getByTestId("confirm-dialog-confirm").click();
    await completed;
    await admin.getByTestId("nav-trading-accounts").click();
    await expect(admin.getByTestId("account-status").first()).toHaveText(
        "Active",
    );

    await trader.reload();
    await expect(trader.getByTestId("account-status").first()).toHaveText(
        "Active",
    );
});
