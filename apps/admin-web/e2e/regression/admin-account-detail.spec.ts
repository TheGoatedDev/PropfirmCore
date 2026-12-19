import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { adminUrl, traderUrl } from "@propfirmcore/test-utils/ports";

const INSPECT_TESTID = /^trading-account-inspect-/u;
const ACCOUNT_URL = /\/trading-accounts\/[^/]+$/u;

async function signInAdmin(page: Page) {
    await page.goto(`${adminUrl}/signin`);
    await page.getByTestId("sign-in-email").fill("admin@example.com");
    await page.getByTestId("sign-in-password").fill("changeme");
    await page.getByTestId("sign-in-submit").click();
    await expect(page.getByTestId("home-heading")).toBeVisible();
}

test("admin inspects, resyncs, and fails a trading account", async ({
    browser,
}) => {
    const trader = await browser.newPage();
    await trader.goto(`${traderUrl}/signup`);
    await trader.getByTestId("sign-up-name").fill("Trader");
    await trader
        .getByTestId("sign-up-email")
        .fill(`t${crypto.randomUUID()}@example.com`);
    await trader.getByTestId("sign-up-password").fill("password12");
    await trader.getByTestId("sign-up-submit").click();
    await trader.getByTestId("product-buy-50k").click();
    const payment = trader.getByTestId("payment-id");
    await expect(payment).toBeVisible();
    const paymentId = (await payment.textContent())
        ?.replace("Payment ID:", "")
        .trim();

    const admin = await browser.newPage();
    await signInAdmin(admin);
    await admin.getByTestId("nav-payments").click();
    // Routes load lazily: wait for the page before using its filter.
    await expect(
        admin.getByRole("navigation", { name: "breadcrumb" })
    ).toContainText("Payments");
    await admin.getByTestId("table-filter").fill(paymentId ?? "");
    const completed = admin.waitForResponse(
        (r) => r.url().includes("/complete") && r.ok()
    );
    await admin.getByTestId(`payment-complete-${paymentId}`).click();
    await admin.getByTestId("confirm-dialog-confirm").click();
    await completed;

    await trader.reload();
    await trader.getByTestId(INSPECT_TESTID).click();
    await expect(trader).toHaveURL(ACCOUNT_URL);
    const id = new URL(trader.url()).pathname.split("/").pop() ?? "";

    await admin.getByTestId("nav-trading-accounts").click();
    // Routes load lazily: wait for the page before using its filter.
    await expect(
        admin.getByRole("navigation", { name: "breadcrumb" })
    ).toContainText("Trading accounts");
    await admin.getByTestId("table-filter").fill(id);
    await expect(admin).toHaveURL(new RegExp(`[?&]q=${id}`, "u"));
    await admin.getByTestId(`account-inspect-${id}`).click();
    await expect(admin).toHaveURL(new RegExp(`/trading-accounts/${id}$`, "u"));

    await expect(admin.getByTestId("account-detail-status")).toHaveText(
        "Active"
    );
    await expect(admin.getByTestId("account-breaches-empty")).toBeVisible();

    const resynced = admin.waitForResponse(
        (r) => r.url().endsWith(`/${id}/resync-ruleset`) && r.ok()
    );
    await admin.getByTestId("account-resync").click();
    await resynced;

    await admin.getByTestId("account-fail").click();
    await admin.getByTestId("confirm-dialog-confirm").click();
    await expect(admin.getByTestId("account-detail-status")).toHaveText(
        "Failed"
    );
    await expect(admin.getByTestId("account-pass")).toBeDisabled();
});
