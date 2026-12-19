import type { APIRequestContext, Page } from "@playwright/test";
import { expect, request, test } from "@playwright/test";
import { apiUrl, traderUrl } from "@propfirmcore/test-utils/ports";

async function setAffiliates(admin: APIRequestContext, on: boolean) {
    const got = await admin.get("/v1/firm");
    const live = (await got.json()) as { modules: Record<string, unknown> };
    const put = await admin.put("/v1/firm", {
        headers: { "if-match": got.headers().etag ?? "" },
        data: { ...live, modules: { ...live.modules, affiliates: on } },
    });
    expect(put.ok(), await put.text()).toBe(true);
}

async function signUp(page: Page) {
    await page.getByTestId("sign-up-name").fill("Trader");
    await page
        .getByTestId("sign-up-email")
        .fill(`t${crypto.randomUUID()}@example.com`);
    await page.getByTestId("sign-up-password").fill("password12");
    await page.getByTestId("sign-up-submit").click();
    await expect(page).toHaveURL(`${traderUrl}/`);
}

async function codeOf(page: Page): Promise<string> {
    await page.getByTestId("nav-affiliate").click();
    await page.getByTestId("affiliate-join").click();
    return (await page.getByTestId("affiliate-code").textContent()) ?? "";
}

test("the first referral link a visitor opens refers their sign-up", async ({
    browser,
}) => {
    const admin = await request.newContext({
        baseURL: apiUrl,
        extraHTTPHeaders: { origin: apiUrl },
    });
    await admin.post("/v1/auth/sign-in/email", {
        data: { email: "admin@example.com", password: "changeme" },
    });
    await setAffiliates(admin, true);
    try {
        const first = await browser.newPage();
        await first.goto(`${traderUrl}/signup`);
        await signUp(first);
        const firstCode = await codeOf(first);

        const second = await browser.newPage();
        await second.goto(`${traderUrl}/signup`);
        await signUp(second);
        const secondCode = await codeOf(second);

        // A fresh visitor opens the first link, then the second.
        const visitor = await (await browser.newContext()).newPage();
        await visitor.goto(`${traderUrl}/signup?ref=${firstCode}`);
        await expect
            .poll(
                async () =>
                    (await visitor.context().cookies()).find(
                        (c) => c.name === "pfc_ref"
                    )?.value
            )
            .toBe(firstCode);
        await visitor.goto(`${traderUrl}/signup?ref=${secondCode}`);
        await signUp(visitor);

        await first.reload();
        await expect(
            first.getByTestId("affiliate-referrals").getByRole("row")
        ).toHaveCount(2);
        await second.reload();
        await expect(second.getByTestId("affiliate-referrals")).toContainText(
            "No one has signed up"
        );
    } finally {
        await setAffiliates(admin, false);
    }
});
