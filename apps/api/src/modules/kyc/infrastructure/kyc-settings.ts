/** Set once at boot (main.ts). */
export const kycSettings: { traderUrl: string } = {
    traderUrl: "http://localhost:5173",
};

export function kycReturnUrl(): string {
    return new URL("/kyc/return", kycSettings.traderUrl).toString();
}
