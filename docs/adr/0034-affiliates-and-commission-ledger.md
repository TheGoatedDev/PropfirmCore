# Affiliates, first-touch referrals and a Commission ledger

A User opts in as an Affiliate and gets an 8-character Referral code. A link with `?ref=<code>` on any trader page stores the code in a first-party cookie for `affiliates.cookieDays`. Only the first valid code is kept (first touch). Sign-up sends it as `referralCode`. A Better Auth `user.create.before` hook resolves it and sets `referredById` and `referredAt` on the new User. An unknown or disabled code, or the module being off, is ignored and sign-up goes on. A User is never re-attributed after sign-up.

Each paid Payment by a Referred User earns one Commission when it is inside the Commission window (`referredAt` plus `affiliates.windowMonths`), the Affiliate is not disabled and the module is on. The amount is the Payment amount times the Product's `affiliate.rate`, else the firm's `affiliates.rate`. The rate is copied onto the Commission row. Every purchase in the window earns, not only the first.

Commission follows its Payment inside `applyPaymentEvent`, under the same row lock, so a redelivered event changes nothing (ADR 0031):

| Payment move            | Unpaid Commission | Paid Commission       |
| ----------------------- | ----------------- | --------------------- |
| pending → paid          | accrues           | —                     |
| paid → disputed         | held              | unchanged             |
| disputed → paid (won)   | accrued           | unchanged             |
| paid → refunded         | reversed          | reversed and Clawback |
| disputed → charged_back | reversed          | reversed and Clawback |

Holds and reversals apply even when the module is off or the Affiliate is disabled. `packages/specs/checkout.qnt` specifies this. Its invariant `reversedNetsZero` says a refunded or charged-back Payment nets the Affiliate zero, paid out or not. The `noClawback` variant must break it.

All money is one ledger, `commission_entries`, with three kinds: `commission`, `clawback` (negative) and `adjustment` (signed, with a note and the staff id). Payable is the sum of unpaid entries, leaving out held and reversed Commissions. It can go negative. A Commission payout marks the whole positive Payable of one Affiliate paid: one `commission_payouts` row, and every counted unpaid entry points at it. It locks the Affiliate row, needs an Idempotency-Key, and applies the KYC cash gate, as a Payout does. Cash leaves by hand (ADR 0001).

`modules.affiliates` stays a boolean. The settings are a separate `affiliates` object with defaults, so the change to `/v1` is additive and older config files load unchanged.

Out of scope: per-Affiliate rates, first-purchase-only, multi-level referrals, vanity codes, partial refunds, emails, and anti-farming beyond first touch.

Rejected:

- Last touch: it lets a coupon site claim traders another Affiliate sent.
- Lifetime Commission: an open-ended liability per Referred User.
- Never reversing on refund: it pays for sales that did not happen.
- Marking each Commission paid: there is no record of one transfer, and negative entries have nowhere to go.
- A Better Auth `input: true` field for the referrer: the client could name any User.
- Reading the cookie on the API: trader-web and the API may be on different origins.
- `modules.affiliates` as an object: a breaking change inside `/v1`.
