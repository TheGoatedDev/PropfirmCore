import { expect, test } from "@playwright/test";
import { traderUrl } from "@propfirmcore/test-utils/ports";

const SIGNIN_PATH = /\/signin$/u;
const ROOT_PATH = /\/$/u;

// The server answers the sign-in guard before any HTML: no "Loading" frame.
test("server redirects by session before rendering", async ({ page }) => {
    const out = await page.request.get(`${traderUrl}/`, { maxRedirects: 0 });
    expect(out.status()).toBe(307);
    expect(out.headers().location).toMatch(SIGNIN_PATH);

    await page.goto(`${traderUrl}/signup`);
    await page.getByTestId("sign-up-name").fill("Trader");
    await page
        .getByTestId("sign-up-email")
        .fill(`t${crypto.randomUUID()}@example.com`);
    await page.getByTestId("sign-up-password").fill("password12");
    await page.getByTestId("sign-up-submit").click();
    await expect(page).toHaveURL(`${traderUrl}/`);

    const guest = await page.request.get(`${traderUrl}/signin`, {
        maxRedirects: 0,
    });
    expect(guest.status()).toBe(307);
    expect(guest.headers().location).toMatch(ROOT_PATH);

    // A signed-in reload renders home without asking /me from the browser.
    const meCalls: string[] = [];
    page.on("request", (r) => {
        if (r.url().includes("/auth/me")) {
            meCalls.push(r.url());
        }
    });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
    await expect(page.getByText("Loading")).toHaveCount(0);
    expect(meCalls).toEqual([]);
});
