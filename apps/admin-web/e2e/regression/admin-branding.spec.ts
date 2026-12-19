import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { adminUrl, traderUrl } from "@propfirmcore/test-utils/ports";

const BRANDING_TITLE = /^Branding · .+ Admin$/u;
const BRAND_STYLE = /<style id="firm-brand">[^<]*--brand:#e11d48;/u;
const NEUTRAL_TITLE = /<title>(?:Trader|Admin)<\/title>/u;

test.describe.configure({ mode: "serial" });

async function signInAdmin(page: Page) {
    await page.goto(`${adminUrl}/signin`);
    await page.getByTestId("sign-in-email").fill("admin@example.com");
    await page.getByTestId("sign-in-password").fill("changeme");
    await page.getByTestId("sign-in-submit").click();
    await expect(page.getByTestId("home-heading")).toBeVisible();
}

async function save(page: Page) {
    const saved = page.waitForResponse(
        (r) =>
            r.url().includes("/firm") &&
            r.request().method() === "PUT" &&
            r.ok()
    );
    await page.getByTestId("brand-save").click();
    await saved;
}

test("admin brands the firm; signed-out trader sees it", async ({
    browser,
    request,
}) => {
    const admin = await browser.newPage();
    await signInAdmin(admin);
    await admin.getByTestId("nav-branding").click();
    await expect(admin).toHaveTitle(BRANDING_TITLE);

    await admin.getByTestId("brand-logoUrl").fill("/e2e-logo.svg");
    await admin.getByTestId("brand-supportEmail").fill("help@e2e.test");
    await admin.getByTestId("brand-color").fill("#e11d48");
    await save(admin);

    // A wide logo must not push the "Admin" label out of the sidebar.
    await admin.evaluate(() => {
        const img = document.querySelector<HTMLImageElement>(
            "[data-testid=brand-logo]"
        );
        if (img) {
            img.style.width = "400px";
        }
    });
    const label = admin.locator("#app-sidebar a span", { hasText: "Admin" });
    const side = await admin.locator("#app-sidebar").boundingBox();
    const box = await label.boundingBox();
    expect(box && side && box.x + box.width).toBeLessThanOrEqual(
        (side?.x ?? 0) + (side?.width ?? 0)
    );

    const trader = await browser.newPage();
    await trader.goto(`${traderUrl}/signin`);
    await expect(trader.getByTestId("support-email")).toContainText(
        "help@e2e.test"
    );
    await expect(trader.getByTestId("brand-logo")).toHaveAttribute(
        "src",
        "/e2e-logo.svg"
    );
    await expect
        .poll(() =>
            trader.locator("style#firm-brand").evaluate((e) => e.textContent)
        )
        .toContain("--brand:#e11d48;");
    await expect(trader).not.toHaveTitle("Trader");

    // The server ships the brand in the HTML itself: no neutral first frame.
    const pages = await Promise.all(
        [`${traderUrl}/signin`, `${adminUrl}/signin`].map(async (url) =>
            (await request.get(url)).text()
        )
    );
    for (const html of pages) {
        expect(html).toMatch(BRAND_STYLE);
        expect(html).not.toMatch(NEUTRAL_TITLE);
    }

    await admin.getByTestId("brand-color").fill("#fff59d");
    await admin.getByTestId("brand-save").click();
    await expect(admin.getByTestId("brand-color-error")).toContainText(
        "needs 3:1"
    );

    // Leave the brand empty for other specs.
    for (const id of ["brand-logoUrl", "brand-supportEmail", "brand-color"]) {
        // biome-ignore lint/performance/noAwaitInLoops: UI fills on one page must run in order
        await admin.getByTestId(id).fill("");
    }
    await save(admin);
});
