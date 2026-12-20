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

/** Joins, and returns the code and the link the page tells them to share. */
async function join(page: Page): Promise<{ code: string; link: string }> {
    await page.getByTestId("nav-affiliate").click();
    await page.getByTestId("affiliate-join").click();
    return {
        code: (await page.getByTestId("affiliate-code").textContent()) ?? "",
        link: await page.getByTestId("affiliate-link").inputValue(),
    };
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
        const firstRef = await join(first);

        const second = await browser.newPage();
        await second.goto(`${traderUrl}/signup`);
        await signUp(second);
        const secondRef = await join(second);

        // A signed-out visitor opens the shared link as given, then the second.
        const visitor = await (await browser.newContext()).newPage();
        await visitor.goto(firstRef.link);
        await expect
            .poll(
                async () =>
                    (await visitor.context().cookies()).find(
                        (c) => c.name === "pfc_ref"
                    )?.value
            )
            .toBe(firstRef.code);
        await visitor.goto(secondRef.link);
        await visitor.goto(`${traderUrl}/signup`);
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
