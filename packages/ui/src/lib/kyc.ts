import type { KycError, KycStatus } from "@propfirmcore/contracts/kyc";

export const kycStatusLabel: Record<KycStatus, string> = {
    none: "Not verified",
    pending: "Checking",
    requires_input: "Needs input",
    verified: "Verified",
    rejected: "Rejected",
};

/** Trader-facing reason for a failed check. */
export const kycErrorCopy: Record<KycError, string> = {
    document_unreadable: "Your document could not be read.",
    document_expired: "Your document has expired.",
    document_unsupported: "That document type is not accepted.",
    selfie_mismatch: "Your selfie did not match the document.",
    other: "Verification did not complete.",
};
