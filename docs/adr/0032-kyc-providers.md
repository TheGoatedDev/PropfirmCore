# KYC through hosted providers, keeping only status and a reference

Admins could only set a boolean `kyc_verified` on a User. Traders had no way to verify themselves, so every payout or funded entry behind the KYC gate waited on staff.

The Firm picks one KYC provider in `modules.kyc.provider`: `manual` (the default, staff verify off-platform), `stripe` (Stripe Identity), `sumsub`, `veriff` or `didit`. Each non-manual provider is a `KycAdapter` with three jobs: start a hosted check and return its single-use url, parse a signed webhook into a KYC event, and link an admin to the provider's record when the provider documents a link.

We store no document data. The User row keeps `kyc_status`, `kyc_provider`, `kyc_provider_ref` (the provider's session or applicant id), `kyc_started_at`, `kyc_last_error` and `kyc_updated_at`. `kyc_last_error` is one of our own codes (`document_unreadable`, `document_expired`, `document_unsupported`, `selfie_mismatch`, `other`), never provider text. Adapters parse webhooks through an allowlist (ids, status, reason codes, timestamps), because Veriff and Didit send names, dates of birth and document numbers in the body. The raw body is never logged. Stripe sessions are never `expand`ed. Redacting data at the provider is left to the Firm.

`kyc_status` replaces the boolean: `none | pending | requires_input | verified | rejected`. The gate still asks one question, `status === 'verified'`. The wire keeps `kycVerified` beside the new fields.

A provider event moves the User only when all of these hold:

- the event's provider is the User's `kyc_provider`, and one of its refs is the User's `kyc_provider_ref`;
- the event is not older than `kyc_started_at`;
- the User is not in `verified` or `rejected`. Those change only by an admin, with one exception: Didit's `Kyc Expired` (an approved document has since expired) moves `verified` back to `requires_input`.

Anything else gets 200 and changes nothing. One row lock on the User covers concurrent deliveries. No event table: Sumsub and Veriff send no event id, and the rules above make a replay a no-op.

The admin override (`PUT /v1/users/{id}/kyc`) sets `verified` or `none` and clears the provider session, so late retries of its events no longer match. "Verify identity" resumes an open session where the provider allows it (Stripe retrieves the same session for a fresh url, Didit returns the open session, Sumsub reuses the applicant) and sets `kyc_started_at` each time.

Keys sit on a `kyc_credentials` row per provider, as a JSON object checked by that provider's zod schema on write and on load. They are never in Firm config. An admin sets them with `PUT /v1/kyc/credentials/{provider}`, behind `kyc:credentials`. A read shows only whether they are set, the mode where the key's prefix tells it, and the last 4 characters. Every process reloads them on the `firm_config` NOTIFY. The Firm cannot switch to a provider until its keys are set (422).

Webhooks arrive at `POST /v1/kyc-webhooks/{provider}`. Bad signatures get 401. Stripe's signature is checked by the SDK. The others are HMAC-SHA256 over the raw body, compared in constant time: Sumsub `X-Payload-Digest` (SHA-512 also accepted, SHA-1 refused), Veriff `x-hmac-signature` plus `x-auth-client`, Didit `X-Signature` with `X-Timestamp` within 300 seconds.

The trader sees the status in a banner, with **Verify identity** or **Try again** when a provider is set, and the same prompt inline when a payout or a funded buy is refused with `kyc_required`. The provider sends them back to `/kyc/return`, which polls `/me` for up to a minute.

Out of scope: attempt caps, AML results as their own state, notifications, more than one active provider.

Before going live on Stripe Identity outside the US and UK, a Firm should confirm with Stripe that prop trading may use it.

Rejected:

- A status enum beside the boolean: two sources of truth.
- Last write wins between the override and webhooks: Stripe retries for 3 days and Veriff for a week, so a late event would undo the admin.
- An admin lock flag: another column and control for what clearing the ref already does.
- KYC keys on `checkout_credentials`: a Firm on manual checkout would need "checkout keys" to verify identity, and the modules would couple.
- Fixed key columns: each one would be null for three providers out of four.
