# PropfirmCore

Eval, then funded, then payout split. Fits a challenge mill or a retail prop firm. One Firm per stack.

## Language

### People

**Firm**:
The business that sells products on this stack. One per stack.
_Avoid_: tenant, organization, brand, mill

**Brand**:
A face the Firm sells under: name, hosts, logos, favicon, support email, brand colour, default mode, surface colours, corner radius. Public. A Firm has one or more; one is the default. The Host picks the Brand; an unknown Host gets the default. Owns its Products. Shows "by <Firm>" when its name differs from the Firm's. A Trader signs in on any Brand with one login. Never changes status colours.
_Avoid_: theme, skin, white label, tenant

**User**:
A login identity. May own many trading accounts, or none.

**Trader**:
A User who buys products, trades, and requests payouts. Defined by what they do, not by Role: any User may be one.
_Avoid_: customer, client, account holder

**Staff**:
A User whose Role grants at least one Permission. Operates the Firm within that Role. May act on another User only when that User's Role is within their own; never on themselves or their own Role.
_Avoid_: operator, employee, back office

**Admin**:
Staff with the builtin admin Role: every Permission. At least one Admin is never banned.
_Avoid_: operator, superadmin

**Banned**:
A User who cannot sign in. Their trading accounts and payouts are untouched.
_Avoid_: suspended, disabled, blocked

**KYC**:
The Firm's check that a User is verified. Off = no check.
_Avoid_: identity, verification, AML, onboarding

**KYC status**:
Where a User is in KYC: none, pending, requires input, verified, rejected. Only an admin changes verified or rejected (one exception: an expired document reported by the provider).
_Avoid_: KYC state, verification status

**KYC provider**:
Who checks documents for the Firm: manual (staff, off-platform) or a hosted service (Stripe Identity, Sumsub, Veriff, Didit). We keep only the status and the provider's reference, never document data.
_Avoid_: KYC vendor, IDV

**KYC gate**:
When KYC is on: `payout` blocks sending cash; `funded` also blocks entering a funded phase.
_Avoid_: KYC mode, KYC stage

**Role**:
A named set of Permissions. Every User has exactly one. Builtins, which cannot change: trader (the default, grants nothing) and admin (grants all). Staff may add more, holding only Permissions they hold themselves.
_Avoid_: group, organization role, tenant role, operator

**Permission**:
One action on one resource, such as approving a payout.
_Avoid_: statement, scope, grant, capability

### Offering

**Product**:
A purchasable offering: ordered phases. Belongs to one Brand. Payout spec iff at least one phase is funded.
_Avoid_: challenge, plan, program

**Phase**:
One ordered stage of a Product. Kind is `eval` or `funded`. Own start balance and ruleset.

**Eval**:
Phase kind. Must pass its rules to advance. No payouts.

**Funded**:
Phase kind. Requires a payout spec on the Product. Payouts allowed while the trading account is active on this phase. Not a status.
_Avoid_: live, live account

**Fee**:
Cash price to open a trading account on a Product.
_Avoid_: subscription, tuition

**Ruleset**:
The checks on a Phase: profit target, max drawdown, daily drawdown, min trading days. Optional: consistency, weekend, max lot, max warnings.

**Rule**:
One check on a trading account against a ruleset. Result is `pass`, `fail`, `continue`, `warn`, or `flag`.
_Avoid_: constraint, metric, objective

**Profit target**:
Goal rule. Pass when (equity minus start balance) / start balance meets the fraction. Else continue.

**Max drawdown**:
Fail rule. Fail when (start balance minus equity) / start balance meets the fraction. From start balance, not peak.

**Daily drawdown**:
Fail rule. Fail when (daily start equity minus equity) / daily start equity meets the fraction.

**Min trading days**:
Goal rule. Pass when the book has at least that many trading days. Else continue.

**On breach**:
What an optional rule does when it fires: `fail`, `warn`, or `flag`. Not used on profit target, drawdowns, or min trading days.

**Warning**:
A recorded optional-rule breach. Trader-visible. Account stays active. Does not block pass. Counts toward max warnings.

**Flag**:
A recorded optional-rule breach. Admin-visible. Account stays active. Does not block pass. Does not count toward max warnings.

**Max warnings**:
Fail rule. Fail when this phase's warning count meets the number.

**Consistency**:
Optional rule. Best day's profit, or best trade's profit, over total profit, versus a threshold. Fires on breach.
_Avoid_: volume consistency

**Weekend**:
Optional rule. A fill whose time is Saturday or Sunday in the firm's daily close timezone.

**Max lot**:
Optional rule. An open position's quantity meets the number. Quantity is the snapshot qty, not a converted FX lot.

**Close position**:
Optional follow-on after a breach: the Broker is told to close that position, not the trading account. Loopback does nothing.

**Pending close**:
A close position the Broker has not confirmed yet. Written with the breach, retried until the Broker answers 2xx.

### Book

**Trading account**:
A book that walks a Product's phases. Always owned by a User. Status is `active`, `passed`, or `failed`. A new paid Payment opens a new book; a failed book is not reused for a new purchase (an admin may reactivate it). Holds the ruleset copied when this phase opened. Product edits do not change it unless an admin overwrites.
_Avoid_: Account, challenge account, reset, restart

**Active**:
Currently on a phase. Eval or funded.

**Passed**:
No phases left. Terminal.

**Failed**:
A fail rule fired, or an admin forced it. Final unless an admin reactivates it. Open payouts are not auto-rejected.

**Force pass**:
Admin sets status to `passed`. Skips rules.

**Force fail**:
Admin sets status to `failed`. Skips rules. Active accounts only: a passed account cannot be failed.

**Reactivate**:
Admin returns a `failed` account to `active` on the same phase, book and ruleset. Rules apply again on the next settle. Failed accounts only.
_Avoid_: reset, restart, revive

**Equity**:
Mark-to-market value of the book. Snapshot is truth.

**Sim**:
Play money on a trading account. Not cash.

**Balance**:
Sim cash on the book.

**Start balance**:
Size this phase opened with.

**Daily start equity**:
Equity when the current trading day began.

### Clock

**Daily close**:
Firm wall-clock that ends a trading day.

**Trading day**:
The day key the daily close assigns to a timestamp.

### Market

**Snapshot**:
Point-in-time book: equity, balance, positions.

**Fill**:
One execution. Counts toward trading days.
_Avoid_: tick, quote, order, trade

**Position**:
A lot on the book, open or closed.

**Instrument**:
A tradable spec: symbol, asset class, tick, multiplier, currency.

**Asset class**:
`fx`, `futures`, `crypto`, or `equity`.

**Ingest**:
Inbound feed of snapshots and fills onto an existing trading account. Unknown id is rejected. Does not open a book. The Ingest key must match the account's Broker.
_Avoid_: webhook, stream

**Ingest key**:
A Broker's secret that authorizes Ingest for its trading accounts. The server makes it; an Admin sees it once, on rotate. Rotate cuts over at once. An Admin may revoke it; then Ingest is refused.
_Avoid_: API key, webhook secret, token

**Broker**:
The platform a trading account lives on. A Firm has many. A Product lists which. The trader picks at buy. Immutable after.
_Avoid_: platform, venue, Broker adapter

### Money on the API

**Minor units**:
How the API sends money: an integer in the currency's smallest unit, beside an ISO 4217 `currency`. Storage and the rules work in major units; routes convert. Broker-reported ingest values (snapshot equity and balance) stay major units. See ADR 0020.
_Avoid_: cents, pence, decimal amount

**Idempotency key**:
A client-chosen `Idempotency-Key` header on a POST. Required on a POST that moves money. A retry with the same key gets the first response back. Kept 24 hours.
_Avoid_: request id, dedupe key

### Money in

**Payment**:
Money in for a Product. Status is `pending`, `paid`, `failed`, `canceled`, `refunded`, `disputed`, or `charged_back`. `failed` = provider said no money. `canceled` = abandoned before money. A paid Payment opens a new trading account. `refunded` = all of it went back; the account fails. `disputed` = the cardholder's bank opened a dispute; payouts on the account wait. `charged_back` = the dispute was lost; the account fails. Transitions are in ADR 0031.
_Avoid_: Invoice, charge, order

### Money out

**Payout**:
Money out. An obligation to send the trader their share of funded sim profit. Cash leaves the firm by hand, or through a Rail.
_Avoid_: Withdrawal, profit split, disbursement

**Payout split**:
Trader share of sim profit, 0 to 1, on the product.

**Payout mode**:
When sim money moves, and whether fills freeze while a payout is pending. `debitOnApprove` withdraws on approve. `freezeUntilApproved` also freezes fills until approve.
_Avoid_: Debit on request

**Frozen**:
Fills refused. Snapshots still settle. True while a `freezeUntilApproved` payout is pending. Not a trading-account status.

**Pending**:
Trader requested a payout. Nothing deducted yet. The amount is reserved against available.

**Approved**:
Admin accepted the request. The bridge has withdrawn the amount from the trading account. Cash has not been sent.

**Sending**:
Pay handed the current attempt to a Rail. Waiting for the rail to report sent or failed. Cannot be rejected. Failed goes back to approved; Pay again starts the next attempt.
_Avoid_: Processing, in flight

**Rejected**:
Admin or policy denied the request. If it was already approved, the bridge deposits the amount back.
_Avoid_: Canceled, declined

**Paid**:
Cash sent: an admin marked it sent by hand, or the Rail confirmed the current attempt. No sim change.
_Avoid_: Settled, completed

**Destination**:
Where a trader's cash goes: a bank account (IBAN, ACH, UK sort code) or a USDC wallet. Stored encrypted. Confirmed by email, then usable after a hold. A payout copies its destination at request time; later edits do not change it.
_Avoid_: Payment method, beneficiary

**Rail**:
What sends cash for one destination kind, set in `payout.rails`: `webhook` (the firm's own payer service, signed) `wise` (bank only, from the firm's Wise balance), or `usdc` (crypto only, from the firm's Circle wallet). A kind with no rail is paid by hand from the CSV export. Each Pay is one attempt, keyed `<payoutId>:<attempt>`. Rules in ADR 0032.
_Avoid_: Payment provider, gateway

**Available**:
`(equity - startBalance) * split - sum(pending + approved)`.

**Uncoverable**:
Approve-time check when live available is less than the requested amount. Firm policy, optional product override: `failApprove` leaves it pending; `autoReject` sets `rejected` with reason `uncoverable`.

**Bridge**:
Outbound port on a Broker. Withdraw and deposit move sim. Freeze and unfreeze do not. Provision creates the remote book and returns login and password. Loopback does it in this process. HTTP ingest is inbound snapshots and fills, not this.
_Avoid_: Broker adapter

**MT5 bridge**:
The service that is a webhook Broker for an MT5 server. Links a trading account to an MT5 user by the account id on the user.
_Avoid_: MT5 adapter, connector

**Bridge key**:
A Broker's secret sent on outbound bridge calls. Set or cleared by an Admin. Optional. Only on an HTTP adapter Broker.
_Avoid_: API key, webhook secret, token

**Provision**:
Bridge action when a Payment completes. The Broker creates the remote book and returns login and password. Failure leaves the Payment pending and does not insert a trading account.

**Loopback**:
The default bridge. Applies `applyPayout` here: equity, balance, and daily start move; rules do not run. Freeze and unfreeze are no-ops. Provision returns login = account id, password = `loopback`.

**HTTP adapter**:
Bridge with `provider: "webhook"`. POST `{ action, accountId, amount? }` to the broker's `bridge.url`. `withdraw` and `deposit` then `applyPayout`. `freeze` and `unfreeze` do not move sim. `provision` returns `{ login, password }`. Sends the Broker's Bridge key, if set, as `Authorization: Bearer`.

### Referrals

**Affiliate**:
A User who opted in to refer others. Has one Referral code. Any User may be one, Staff included. An Admin may disable an Affiliate: the code stops attributing and no new Commission accrues; the ledger stays.
_Avoid_: partner, referrer, promoter, influencer

**Referral code**:
An Affiliate's 8-character code (Crockford base32). Fixed once made. Shared as a link with `?ref=<code>`.
_Avoid_: promo code, coupon, discount code

**Referred**:
A User who signed up through a Referral code. First touch: the first valid code a visitor opened, within the cookie window, counts. Set at sign-up only; never changed.
_Avoid_: referral, downline, lead

**Commission window**:
How long after sign-up a Referred User's purchases earn Commission, in months. Firm setting.

**Commission rate**:
Fraction 0 to 1 of a Payment's amount. The Product's rate, else the firm default. Copied onto the Commission when it accrues.

**Commission**:
What an Affiliate earns for one paid Payment by a Referred User inside the Commission window. At most one per Payment. Status is `accrued`, `held`, or `reversed`. Paid once a Commission payout includes it.
_Avoid_: bonus, reward, kickback

**Held**:
A Commission whose Payment is disputed. Not payable. Back to `accrued` if the dispute is won; `reversed` if lost.

**Reversed**:
A Commission whose Payment was refunded or charged back. Counts for nothing. If it was already paid, a Clawback offsets it.

**Clawback**:
A negative ledger entry for a paid Commission whose Payment was later refunded or charged back. Offsets the next Commission payout.

**Adjustment**:
A signed ledger entry Staff add by hand, with a required note.
_Avoid_: correction, bonus

**Payable**:
The sum of an Affiliate's unpaid ledger entries, leaving out Held and Reversed Commissions. May be negative.

**Commission payout**:
Staff marking an Affiliate's whole Payable paid, when positive. Cash leaves the firm by hand, as with a Payout. Includes every unpaid entry that counts.
_Avoid_: affiliate payout, withdrawal
