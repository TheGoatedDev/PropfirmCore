# Money is minor units on the wire, major units inside

The API standard sends money as integer minor units with an ISO 4217 `currency`. Storage (`double precision`) and `packages/domain` work in major units, and the rule engine does its fraction maths there.

Only the wire changed. Routes convert at the boundary with helpers in `packages/contracts` (`toMinor`/`fromMinor`, and `tradingAccountToWire`, `productToWire`, `firmToWire` with their `FromWire` pairs), using the currency's digits from `Intl`. Payments, payouts, stats, trading accounts, product phase balance and fee, and the firm config all go out in minor units. The web apps convert back once when they fetch, so display still goes through `formatAmount`.

The ingest boundary follows the same rule. A Broker sends snapshot equity and balance, and position `realizedPnl`, as integer minor units with `currency`, which must be the firm's checkout currency (otherwise 422 `currency_mismatch`). A fill's `currency` is the instrument's ISO 4217 code; its `price` is a market price, not an amount, and stays a decimal. The route converts to major units before it publishes to NATS, and the snapshot list converts back. An earlier version of this ADR left ingest in float major units; full compliance with the API standard removed that exception.

Rejected: migrating columns and the domain to integer minor units in the same change (touches every rule and every stored book for no change on the wire).
