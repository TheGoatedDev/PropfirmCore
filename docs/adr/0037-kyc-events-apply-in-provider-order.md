# KYC events apply in provider order

ADR 0032 made a replayed provider event a no-op, but not a late one. Providers retry for days, in any order, so a `pending` sent before a `requires_input` could arrive after it and move the User back to pending, with nothing left to move them on.

`kyc_updated_at` now holds the time of the provider event that last moved the User, not when we applied it. An event older than that is ignored (`older_than_last`). Starting a check and the admin override still set it to now, so an event from before either one is ignored too. Adapters without an event time use the delivery time, as before.

The rule is checked in `packages/specs/kyc.qnt`, together with "after an admin sets the status, no provider event moves it until a new start".

Rejected: ranking statuses (a trader really can go from requires input back to pending), and an event table (Sumsub and Veriff send no event id).
