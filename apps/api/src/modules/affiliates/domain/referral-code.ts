import { referralCodeAlphabet } from "@propfirmcore/contracts/affiliates";

/** A random 8-character referral code. 256 is a multiple of 32: no bias. */
export function newReferralCode(
    random: (n: number) => Uint8Array = (n) =>
        crypto.getRandomValues(new Uint8Array(n))
): string {
    return Array.from(
        random(8),
        (b) => referralCodeAlphabet[b % referralCodeAlphabet.length]
    ).join("");
}
