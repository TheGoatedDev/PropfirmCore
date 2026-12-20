import { describe, expect, it } from "vitest";
import { renderEmail } from "./index.ts";

const props = {
    brand: { firmName: "Acme Funding", color: "#2563eb" },
    confirmUrl: "https://t.example.com/c?token=abc",
    destination: "IBAN •• 1234",
    holdHours: 24,
    traderName: "Ann <script>",
};

describe("renderEmail", () => {
    it("renders html and text with the firm brand and link", async () => {
        const mail = await renderEmail("confirmDestination", props);
        expect(mail.subject).toBe("Confirm your payout destination");
        expect(mail.html).toContain("Acme Funding");
        expect(mail.html).toContain('href="https://t.example.com/c?token=abc"');
        expect(mail.html).not.toContain("PropfirmCore");
        expect(mail.text).toContain("IBAN •• 1234");
        expect(mail.text).toContain("24 hours");
    });

    it("escapes trader text", async () => {
        const mail = await renderEmail("confirmDestination", props);
        expect(mail.html).not.toContain("<script>");
    });

    it("drops the hold sentence when there is no hold", async () => {
        const mail = await renderEmail("confirmDestination", {
            ...props,
            holdHours: 0,
        });
        expect(mail.text).not.toContain("hours after you confirm");
    });
});
