import type { APIRequestContext } from "@playwright/test";
import { expect, request, test } from "@playwright/test";
import { adminUrl, apiUrl } from "@propfirmcore/test-utils/ports";

async function setAffiliates(admin: APIRequestContext, on: boolean) {
    const got = await admin.get("/v1/firm");
    const live = (await got.json()) as { modules: Record<string, unknown> };
    const put = await admin.put("/v1/firm", {
        headers: { "if-match": got.headers().etag ?? "" },
        data: { ...live, modules: { ...live.modules, affiliates: on } },
    });
    expect(put.ok(), await put.text()).toBe(true);
}

test.use({ viewport: { width: 390, height: 844 } });

test("affiliate detail fits a phone screen", async ({ page }) => {
    const admin = await request.newContext({
        baseURL: apiUrl,
        extraHTTPHeaders: { origin: apiUrl },
    });
    await admin.post("/v1/auth/sign-in/email", {
        data: { email: "admin@example.com", password: "changeme" },
    });
    await setAffiliates(admin, true);
    try {
        const trader = await request.newContext({
            baseURL: apiUrl,
            extraHTTPHeaders: { origin: apiUrl },
        });
        // A long email is the worst case for the section title.
        const email = `narrow${crypto.randomUUID()}@example.com`;
        await trader.post("/v1/auth/sign-up/email", {
            data: { name: "Narrow", email, password: "password12" },
        });
        const joined = await trader.post("/v1/me/affiliate");
        expect(joined.ok(), await joined.text()).toBe(true);
        const me = (await (await trader.get("/v1/auth/me")).json()) as {
            id: string;
        };

        const adjusted = await admin.post(
            `/v1/affiliates/${me.id}/adjustments`,
            {
                headers: { "idempotency-key": crypto.randomUUID() },
                data: { amount: 1250, note: "Bonus for the launch week" },
            }
        );
        expect(adjusted.ok(), await adjusted.text()).toBe(true);

        await page.goto(`${adminUrl}/signin`);
        await page.getByTestId("sign-in-email").fill("admin@example.com");
        await page.getByTestId("sign-in-password").fill("changeme");
        await page.getByTestId("sign-in-submit").click();
        await expect(page.getByTestId("home-heading")).toBeVisible();
        await page.goto(`${adminUrl}/affiliates/${me.id}`);
        await expect(page.getByTestId("affiliate-ledger")).toContainText(
            "Bonus for the launch week"
        );

        const width = page.viewportSize()?.width ?? 0;
        const boxes = await Promise.all(
            ["affiliate-pay", "affiliate-toggle"].map((id) =>
                page.getByTestId(id).boundingBox()
            )
        );
        for (const box of boxes) {
            expect(box && box.x + box.width).toBeLessThanOrEqual(width);
        }
        // A scrolling table is not keyboard-scrollable (axe scrollable-region-focusable).
        const ledger = page.getByTestId("affiliate-ledger").locator("xpath=..");
        const overflow = await ledger.evaluate(
            (el) => el.scrollWidth - el.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(0);
    } finally {
        await setAffiliates(admin, false);
    }
});
