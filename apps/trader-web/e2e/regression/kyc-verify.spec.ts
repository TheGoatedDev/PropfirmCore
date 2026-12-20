import { expect, request, test } from "@playwright/test";
import { apiUrl, traderUrl } from "@propfirmcore/test-utils/ports";

/**
 * Banner, Verify identity, return page. The provider's hosted page needs real
 * keys, so the browser's session call is stubbed to send the trader straight
 * back; the admin override settles the check. Webhooks are covered by int tests.
 */
test("trader starts a KYC check and the return page shows the result", async ({
    page,
}) => {
    const admin = await request.newContext({
        baseURL: apiUrl,
        extraHTTPHeaders: { origin: apiUrl },
    });
    const signin = await admin.post("/v1/auth/sign-in/email", {
        data: { email: "admin@example.com", password: "changeme" },
    });
    expect(signin.ok()).toBe(true);
    const keys = await admin.put("/v1/kyc/credentials/didit", {
        data: {
            apiKey: "didit-e2e-key",
            webhookSecret: "didit-e2e-secret",
            workflowId: crypto.randomUUID(),
        },
    });
    expect(keys.ok()).toBe(true);

    const got = await admin.get("/v1/firm");
    const live = (await got.json()) as {
        modules: Record<string, unknown>;
    };
    const kycOn = await admin.put("/v1/firm", {
        headers: { "if-match": got.headers().etag ?? "" },
        data: {
            ...live,
            modules: {
                ...live.modules,
                kyc: { enabled: true, gate: "payout", provider: "didit" },
            },
        },
    });
    expect(kycOn.ok()).toBe(true);

    try {
        await page.goto(`${traderUrl}/signup`);
        await page.getByTestId("sign-up-name").fill("Verifying");
        await page
            .getByTestId("sign-up-email")
            .fill(`k${crypto.randomUUID()}@example.com`);
        await page.getByTestId("sign-up-password").fill("password12");
        await page.getByTestId("sign-up-submit").click();

        const banner = page.getByTestId("kyc-banner");
        await expect(banner).toHaveAttribute("data-kyc-status", "none");

        let started = false;
        await page.route("**/v1/me/kyc/session", async (route) => {
            started = true;
            await route.fulfill({
                json: { url: `${traderUrl}/kyc/return` },
            });
        });
        await page.getByTestId("kyc-verify").click();
        const back = page.getByTestId("kyc-return");
        await expect(back).toHaveAttribute("data-status", "none");
        expect(started).toBe(true);
        await expect(banner).toBeHidden();

        const me = await page.request.get(`${apiUrl}/v1/auth/me`, {
            headers: { origin: traderUrl },
        });
        const { id } = (await me.json()) as { id: string };
        const verified = await admin.put(`/v1/users/${id}/kyc`, {
            data: { kycVerified: true },
        });
        expect(verified.ok()).toBe(true);

        // No reload: the page polls /me until the check settles.
        await expect(back).toHaveAttribute("data-status", "verified");
        await expect(back).toContainText("Identity verified");
    } finally {
        const now = await admin.get("/v1/firm");
        const reset = await admin.put("/v1/firm", {
            headers: { "if-match": now.headers().etag ?? "" },
            data: { ...(await now.json()), modules: live.modules },
        });
        expect(reset.ok()).toBe(true);
    }
});
