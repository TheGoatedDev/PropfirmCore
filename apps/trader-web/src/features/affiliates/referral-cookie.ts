import { getReferralCode } from "@propfirmcore/api-client";

const cookieName = "pfc_ref";

/** The Referral code kept from the first link this visitor opened. */
export function readReferral(cookies: string): string | undefined {
    for (const part of cookies.split(";")) {
        const [k, v] = part.trim().split("=");
        if (k === cookieName && v) {
            return decodeURIComponent(v);
        }
    }
    return undefined;
}

/** First touch: only a visitor with no kept code takes a new one. */
export function codeToCheck(
    cookies: string,
    search: string
): string | undefined {
    const ref = new URLSearchParams(search).get("ref")?.trim();
    return ref && !readReferral(cookies) ? ref : undefined;
}

/** Keeps `?ref=` for the Firm's cookie window when the API says it refers. */
export async function captureReferral(): Promise<void> {
    const code = codeToCheck(document.cookie, window.location.search);
    if (!code) {
        return;
    }
    const { data } = await getReferralCode({
        path: { code },
        throwOnError: false,
    });
    if (!data) {
        return;
    }
    // biome-ignore lint/suspicious/noDocumentCookie: one first-party cookie; the Cookie Store API is not in every browser
    document.cookie = `${cookieName}=${encodeURIComponent(data.code)}; Max-Age=${data.cookieDays * 86_400}; Path=/; SameSite=Lax`;
}

export function clearReferral(): void {
    // biome-ignore lint/suspicious/noDocumentCookie: see captureReferral
    document.cookie = `${cookieName}=; Max-Age=0; Path=/; SameSite=Lax`;
}
