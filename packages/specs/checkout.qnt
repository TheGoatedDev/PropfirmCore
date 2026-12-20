// Spec: the Payment lifecycle (checkout, refunds, disputes), and the
// Commission it earns the referring Affiliate (ADR 0034).
// Consumers: apps/api/src/modules/checkout/checkout.replay.int.test.ts (TS).
// Invariant: a Payment provisions at most one trading account, moves only along
// the allowed transitions, fails its account when refunded or charged back,
// and applies each provider event at most once however often it is delivered.
// It earns at most one Commission, held while disputed, and a refunded or
// charged-back Payment nets the Affiliate zero, paid out or not.
//
// The Payment is from a referred User inside the commission window; a unit
// Commission stands for its amount.
//
// `fixed` is the real design. `buggy` drops the event dedupe and `noClawback`
// drops the clawback; each must violate `safe`, or `safe` checks nothing.
module checkout {
  const DEDUPE: bool
  const CLAWBACK: bool

  // Provider event ids and what each one says. Retries reuse the id.
  pure val EVENT_TYPE: int -> str = Map(
    1 -> "paid",
    2 -> "failed",
    3 -> "canceled",
    4 -> "refunded",
    5 -> "disputed",
    6 -> "dispute_won",
    7 -> "dispute_lost",
  )
  pure val EVENTS = EVENT_TYPE.keys()

  pure val ALLOWED: Set[(str, str)] = Set(
    ("pending", "paid"), ("pending", "failed"), ("pending", "canceled"),
    ("paid", "refunded"), ("paid", "disputed"),
    ("disputed", "paid"), ("disputed", "charged_back"),
  )

  var status: str
  var prev: str              // status before the last step
  var accounts: int          // trading accounts provisioned for the payment
  var accountFailed: bool
  var funded: bool           // the account has reached the funded phase
  var providerPaid: bool     // the provider holds the money (for reconcile)
  var seen: Set[int]         // event ids the service has recorded
  var applied: int -> int    // how many times each event changed the payment
  var commission: str        // "none", "accrued", "held" or "reversed"
  var commissionPaid: bool   // a Commission payout included it
  var clawback: int          // negative entries made for it (unpaid)
  var paidOut: int           // cash the Affiliate was marked paid

  // Unpaid entries that count: an accrued unpaid Commission, minus clawbacks.
  def payable: int =
    (if (commission == "accrued" and not(commissionPaid)) 1 else 0) - clawback

  // What a payment transition does to its Commission.
  pure def commissionAfter(c: str, paid: bool, src: str, dst: str): str =
    if (src == "pending" and dst == "paid") "accrued"
    else if (dst == "disputed" and c == "accrued" and not(paid)) "held"
    else if (src == "disputed" and dst == "paid" and c == "held") "accrued"
    else if ((dst == "refunded" or dst == "charged_back") and c != "none") "reversed"
    else c

  // The status an event moves the payment to, or the same status (no-op).
  pure def transition(s: str, t: str): str =
    if (s == "pending" and t == "paid") "paid"
    else if (s == "pending" and t == "failed") "failed"
    else if (s == "pending" and t == "canceled") "canceled"
    else if (s == "paid" and t == "refunded") "refunded"
    else if (s == "paid" and t == "disputed") "disputed"
    else if (s == "disputed" and t == "dispute_won") "paid"
    else if (s == "disputed" and t == "dispute_lost") "charged_back"
    else s

  action init = all {
    status' = "pending",
    prev' = "pending",
    accounts' = 0,
    accountFailed' = false,
    funded' = false,
    providerPaid' = false,
    seen' = Set(),
    applied' = EVENTS.mapBy(_ => 0),
    commission' = "none",
    commissionPaid' = false,
    clawback' = 0,
    paidOut' = 0,
  }

  action commissionUnchanged = all {
    commission' = commission, commissionPaid' = commissionPaid,
    clawback' = clawback, paidOut' = paidOut,
  }

  // The Commission side of a payment move from `src` to `dst`.
  action commissionMoves(src: str, dst: str): bool = all {
    commission' = commissionAfter(commission, commissionPaid, src, dst),
    commissionPaid' = commissionPaid,
    clawback' =
      if (CLAWBACK and (dst == "refunded" or dst == "charged_back") and commissionPaid
          and commission != "reversed") clawback + 1
      else clawback,
    paidOut' = paidOut,
  }

  action unchangedEnv = all { funded' = funded, providerPaid' = providerPaid }

  // Provider: delivers event e, new or a retry; the service handles it at once.
  action webhook(e: int): bool = {
    val fresh = not(DEDUPE) or not(seen.contains(e))
    val target = if (fresh) transition(status, EVENT_TYPE.get(e)) else status
    val moved = target != status
    all {
      status' = target,
      prev' = status,
      accounts' = if (moved and status == "pending" and target == "paid") accounts + 1 else accounts,
      accountFailed' = (accountFailed or (moved and (target == "refunded" or target == "charged_back"))),
      seen' = seen.union(Set(e)),
      applied' = if (moved) applied.setBy(e, n => n + 1) else applied,
      providerPaid' = (providerPaid or EVENT_TYPE.get(e) == "paid"),
      funded' = funded,
      commissionMoves(status, target),
    }
  }

  // Provider: the customer pays; the webhook may never arrive.
  action customerPays: bool = all {
    not(providerPaid),
    providerPaid' = true,
    status' = status, prev' = status, accounts' = accounts,
    accountFailed' = accountFailed, seen' = seen, applied' = applied, funded' = funded,
    commissionUnchanged,
  }

  // Admin: Complete asks the provider and completes only when it holds the money.
  action adminComplete: bool = {
    val ok = status == "pending" and providerPaid
    all {
      status' = if (ok) "paid" else status,
      prev' = status,
      accounts' = if (ok) accounts + 1 else accounts,
      accountFailed' = accountFailed, seen' = seen, applied' = applied,
      unchangedEnv,
      commissionMoves(status, if (ok) "paid" else status),
    }
  }

  // Trader: the account passes its evaluation and becomes funded.
  action accountFunds: bool = all {
    accounts == 1, not(funded), not(accountFailed),
    funded' = true,
    status' = status, prev' = status, accounts' = accounts,
    accountFailed' = accountFailed, seen' = seen, applied' = applied,
    providerPaid' = providerPaid,
    commissionUnchanged,
  }

  // Admin: Refund is accepted only for a paid, unfunded account. The provider
  // confirms later with a "refunded" webhook, so the status does not move here.
  action adminRefund: bool = all {
    status == "paid", not(funded),
    status' = status, prev' = status, accounts' = accounts,
    accountFailed' = accountFailed, seen' = seen, applied' = applied,
    unchangedEnv,
    commissionUnchanged,
  }

  // Admin: mark the Affiliate's whole payable balance paid, when positive.
  // Every unpaid entry that counts goes into the Commission payout.
  action markPaid: bool = all {
    payable > 0,
    commissionPaid' = (commissionPaid or commission == "accrued"),
    clawback' = 0,
    paidOut' = paidOut + payable,
    commission' = commission,
    status' = status, prev' = status, accounts' = accounts,
    accountFailed' = accountFailed, seen' = seen, applied' = applied,
    unchangedEnv,
  }

  // Every branch of `step` is a named action, so replayers can dispatch on mbt::actionTaken.
  action step = any {
    nondet e = EVENTS.oneOf()
    webhook(e),
    customerPays,
    adminComplete,
    accountFunds,
    adminRefund,
    markPaid,
  }

  val atMostOneAccount = accounts <= 1
  val accountIffPaid =
    (accounts == 1) == Set("paid", "refunded", "disputed", "charged_back").contains(status)
  val allowedTransition = prev == status or ALLOWED.contains((prev, status))
  val refundedOrChargedBackAccountFailed =
    Set("refunded", "charged_back").contains(status) implies accountFailed
  val duplicateEventNoEffect = EVENTS.forall(e => applied.get(e) <= 1)
  val commissionIffPaid = (commission != "none") == (accounts == 1)
  val heldOnlyWhileDisputed = commission == "held" implies status == "disputed"
  val reversedNetsZero =
    Set("refunded", "charged_back").contains(status) implies paidOut + payable == 0
  val paidAtMostOnce = paidOut <= 1
  val safe = atMostOneAccount and accountIffPaid and allowedTransition
    and refundedOrChargedBackAccountFailed and duplicateEventNoEffect
    and commissionIffPaid and heldOnlyWhileDisputed and reversedNetsZero
    and paidAtMostOnce
}

module fixed {
  import checkout(DEDUPE = true, CLAWBACK = true).*
}

module buggy {
  import checkout(DEDUPE = false, CLAWBACK = true).*
}

module noClawback {
  import checkout(DEDUPE = true, CLAWBACK = false).*
}
