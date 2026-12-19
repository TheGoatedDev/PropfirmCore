import { expect, test } from "@playwright/test";
import { adminUrl, traderUrl } from "@propfirmcore/test-utils/ports";

const BROKER_URL = /\/brokers\/[a-z][a-z0-9]{23}$/u;
const CUID = /^[a-z][a-z0-9]{23}$/u;
const INGEST_KEY = /^pfc_ik_/u;
const PRODUCT_URL = /\/products\/[a-z][a-z0-9]{23}$/u;
const BROKERS_URL = /\/brokers$/u;
const LOOPBACK_URL = /\/brokers\/loopback$/u;

test.describe.configure({ mode: "serial" });

async function signInAdmin(page: import("@playwright/test").Page) {
    await page.goto(`${adminUrl}/signin`);
    await page.getByTestId("sign-in-email").fill("admin@example.com");
    await page.getByTestId("sign-in-password").fill("changeme");
    await page.getByTestId("sign-in-submit").click();
    await expect(page.getByTestId("home-heading")).toBeVisible();
}

test("admin renames firm and it sticks", async ({ page }) => {
    await signInAdmin(page);
    await page.getByTestId("nav-firm").click();
    await expect(page.getByTestId("firm-heading")).toBeVisible();
    await expect(page.getByTestId("firm-name")).not.toHaveValue("");
    const name = `Acme ${crypto.randomUUID().slice(0, 8)}`;
    await page.getByTestId("firm-name").fill(name);
    const saved = page.waitForResponse(
        (r) =>
            r.url().includes("/firm") &&
            r.request().method() === "PUT" &&
            r.ok()
    );
    await page.getByTestId("firm-save").click();
    await saved;
    await page.reload();
    await expect(page.getByTestId("firm-heading")).toBeVisible();
    await expect(page.getByTestId("firm-name")).toHaveValue(name);
});

test("admin adds broker and product; trader can buy", async ({ browser }) => {
    const admin = await browser.newPage();
    await signInAdmin(admin);

    await admin.getByTestId("nav-brokers").click();
    await admin.getByTestId("add-broker").click();
    await admin.getByTestId("broker-name").fill("E2E");
    const savedBroker = admin.waitForResponse(
        (r) =>
            r.url().includes("/firm") &&
            r.request().method() === "PUT" &&
            r.ok()
    );
    await admin.getByTestId("broker-save").click();
    await savedBroker;
    await expect(admin).toHaveURL(BROKER_URL);
    await expect(admin.getByTestId("broker-id")).toHaveValue(CUID);
    await expect(admin.getByTestId("broker-ingest-key")).toHaveValue(
        INGEST_KEY
    );
    await expect(admin.getByTestId("broker-ingest-status")).toHaveText("Set");

    await admin.getByTestId("nav-products").click();
    await admin.getByTestId("add-product").click();
    await admin.getByTestId("product-name").fill("E2E free");
    await admin.getByTestId("product-broker-loopback").click();
    const savedProduct = admin.waitForResponse(
        (r) =>
            r.url().includes("/firm") &&
            r.request().method() === "PUT" &&
            r.ok()
    );
    await admin.getByTestId("product-save").click();
    await savedProduct;
    await expect(admin).toHaveURL(PRODUCT_URL);
    const productId = admin.url().split("/").pop() ?? "";

    const trader = await browser.newPage();
    const email = `t${crypto.randomUUID()}@example.com`;
    await trader.goto(`${traderUrl}/signup`);
    await trader.getByTestId("sign-up-name").fill("Trader");
    await trader.getByTestId("sign-up-email").fill(email);
    await trader.getByTestId("sign-up-password").fill("password12");
    await trader.getByTestId("sign-up-submit").click();
    await expect(trader.getByTestId("products-heading")).toBeVisible();
    await expect(trader.getByText("E2E free", { exact: true })).toBeVisible();
    await trader.getByTestId(`product-buy-${productId}`).click();
    await expect(trader.getByTestId("account-status").first()).toHaveText(
        "Active"
    );
});

test("broker rows open via the Inspect action, not a row click", async ({
    page,
}) => {
    await signInAdmin(page);
    await page.getByTestId("nav-brokers").click();
    await expect(page).toHaveURL(BROKERS_URL);
    await page.getByTestId("table-row-0").click();
    await expect(page).toHaveURL(BROKERS_URL);
    await page.getByTestId("broker-inspect-loopback").click();
    await expect(page).toHaveURL(LOOPBACK_URL);
});

test("admin rotates and revokes a broker ingest key", async ({ page }) => {
    await signInAdmin(page);
    await page.getByTestId("nav-brokers").click();
    await page.getByTestId("add-broker").click();
    await page.getByTestId("broker-name").fill("E2E keys");
    await page.getByTestId("broker-save").click();
    const key = page.getByTestId("broker-ingest-key");
    await expect(key).toHaveValue(INGEST_KEY);
    const first = await key.inputValue();
    await page.getByTestId("broker-ingest-done").click();
    await expect(key).toBeHidden();

    await page.getByTestId("broker-ingest-rotate").click();
    await page.getByTestId("broker-ingest-rotate-confirm").click();
    await expect(key).toHaveValue(INGEST_KEY);
    expect(await key.inputValue()).not.toBe(first);
    await page.getByTestId("broker-ingest-done").click();

    await page.getByTestId("broker-ingest-revoke").click();
    await page.getByTestId("broker-ingest-revoke-confirm").click();
    await expect(page.getByTestId("broker-ingest-status")).toHaveText(
        "Missing"
    );
    await expect(page.getByTestId("broker-ingest-rotate")).toHaveText(
        "Generate"
    );
});
