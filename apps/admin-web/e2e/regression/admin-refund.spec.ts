import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { adminUrl, traderUrl } from "@propfirmcore/test-utils/ports";

async function signInAdmin(page: Page) {
    await page.goto(`${adminUrl}/signin`);
    await page.getByTestId("sign-in-email").fill("admin@example.com");
    await page.getByTestId("sign-in-password").fill("changeme");
    await page.getByTestId("sign-in-submit").click();
    await expect(page.getByTestId("home-heading")).toBeVisible();
}

test("admin refunds a paid manual payment and its account fails", async ({
    browser,
}) => {
    const trader = await browser.newPage();
    await trader.goto(`${traderUrl}/signup`);
    await trader.getByTestId("sign-up-name").fill("Refund");
    await trader
        .getByTestId("sign-up-email")
        .fill(`r${crypto.randomUUID()}@example.com`);
    await trader.getByTestId("sign-up-password").fill("password12");
    await trader.getByTestId("sign-up-submit").click();
    await trader.getByTestId("product-buy-50k").click();
    const payment = trader.getByTestId("payment-id");
    await expect(payment).toBeVisible();
    const paymentId =
        (await payment.textContent())?.replace("Payment ID:", "").trim() ?? "";

    const admin = await browser.newPage();
    await signInAdmin(admin);
    await admin.getByTestId("nav-payments").click();
    // Routes load lazily: wait for the page before using its filter.
    await expect(
        admin.getByRole("navigation", { name: "breadcrumb" })
    ).toContainText("Payments");
    await admin.getByTestId("table-filter").fill(paymentId);

    // Refund needs a paid payment.
    await expect(
        admin.getByTestId(`payment-refund-${paymentId}`)
    ).toBeDisabled();

    const completed = admin.waitForResponse(
        (r) => r.url().includes("/complete") && r.ok()
    );
    await admin.getByTestId(`payment-complete-${paymentId}`).click();
    await admin.getByTestId("confirm-dialog-confirm").click();
    await completed;

    const refunded = admin.waitForResponse(
        (r) => r.url().endsWith(`/${paymentId}/refund`) && r.ok()
    );
    await admin.getByTestId(`payment-refund-${paymentId}`).click();
    await admin.getByTestId("confirm-dialog-confirm").click();
    await refunded;
    await expect(admin.getByTestId(`payment-status-${paymentId}`)).toHaveText(
        "Refunded"
    );

    await admin.getByTestId(`payment-inspect-${paymentId}`).click();
    await expect(admin.getByTestId("account-detail-status")).toHaveText(
        "Failed"
    );
});
