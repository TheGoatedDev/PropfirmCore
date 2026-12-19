import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { adminUrl, traderUrl } from "@propfirmcore/test-utils/ports";

const SIGNIN_PATH = /\/signin$/u;
const ROOT_PATH = /\/$/u;

const raw = (page: Page, path: string) =>
    page.request.get(`${adminUrl}${path}`, { maxRedirects: 0 });

// The server answers the staff guard before any HTML: no "Loading" frame.
test("server keeps admin to staff before rendering", async ({ browser }) => {
    const visitor = await browser.newPage();
    const out = await raw(visitor, "/");
    expect(out.status()).toBe(307);
    expect(out.headers().location).toMatch(SIGNIN_PATH);

    // localhost cookies are shared across ports: a trader session reaches admin.
    const trader = await (await browser.newContext()).newPage();
    await trader.goto(`${traderUrl}/signup`);
    await trader.getByTestId("sign-up-name").fill("Trader");
    await trader
        .getByTestId("sign-up-email")
        .fill(`t${crypto.randomUUID()}@example.com`);
    await trader.getByTestId("sign-up-password").fill("password12");
    await trader.getByTestId("sign-up-submit").click();
    await expect(trader).toHaveURL(`${traderUrl}/`);
    const notStaff = await raw(trader, "/");
    expect(notStaff.status()).toBe(307);
    expect(notStaff.headers().location).toMatch(SIGNIN_PATH);

    const admin = await (await browser.newContext()).newPage();
    await admin.goto(`${adminUrl}/signin`);
    await admin.getByTestId("sign-in-email").fill("admin@example.com");
    await admin.getByTestId("sign-in-password").fill("changeme");
    await admin.getByTestId("sign-in-submit").click();
    await expect(admin.getByTestId("home-heading")).toBeVisible();
    const home = await raw(admin, "/signin");
    expect(home.status()).toBe(307);
    expect(home.headers().location).toMatch(ROOT_PATH);

    const meCalls: string[] = [];
    admin.on("request", (r) => {
        if (r.url().includes("/auth/me")) {
            meCalls.push(r.url());
        }
    });
    await admin.reload();
    await expect(admin.getByTestId("home-heading")).toBeVisible();
    await expect(admin.getByText("Loading")).toHaveCount(0);
    expect(meCalls).toEqual([]);
});
