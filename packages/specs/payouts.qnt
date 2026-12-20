// Spec: the Payout lifecycle with a cash rail (webhook, Wise, USDC).
// Consumers: apps/api/src/modules/payouts/payouts.replay.int.test.ts (TS).
// Invariant: cash leaves the firm at most once per payout, a payout is paid
// only when the rail confirms, a rejected payout never sends cash, and the
// trading account is debited exactly while the payout is approved, sending or
// paid, however rail events are retried, reordered or replayed by reconcile.
//
// `fixed` is the real design. Each `buggy*` drops one guard and must violate
// `safe`; CI fails if it does not, because then `safe` checks nothing.
module payouts {
  // Ignore rail events for an attempt that is not the current one.
  const ATTEMPT_GUARD: bool
  // Refuse reject while sending.
  const SENDING_GUARD: bool

  pure val MAX_ATTEMPTS = 3
  pure val ATTEMPTS = 1.to(MAX_ATTEMPTS)

  var status: str          // pending | approved | sending | paid | rejected
  var prev: str
  var attempt: int         // current attempt, 0 before the first pay
  var rail: int -> str     // per attempt: none | inflight | sent | failed
  var debits: int          // net withdrawals from the trading account

  pure val ALLOWED: Set[(str, str)] = Set(
    ("pending", "approved"), ("pending", "rejected"),
    ("approved", "sending"), ("approved", "rejected"),
    ("sending", "paid"), ("sending", "approved"),
  )

  action init = all {
    status' = "pending",
    prev' = "pending",
    attempt' = 0,
    rail' = ATTEMPTS.mapBy(_ => "none"),
    debits' = 0,
  }

  // Admin: approve debits the account.
  action approve: bool = all {
    status == "pending",
    status' = "approved", prev' = status,
    attempt' = attempt, rail' = rail, debits' = debits + 1,
  }

  // Admin: reject; an approved payout is deposited back.
  action reject: bool = all {
    status == "pending" or status == "approved"
      or (not(SENDING_GUARD) and status == "sending"),
    status' = "rejected", prev' = status,
    attempt' = attempt, rail' = rail,
    debits' = if (status == "pending") debits else debits - 1,
  }

  // Admin: pay hands a new attempt to the rail.
  action pay: bool = all {
    status == "approved", attempt < MAX_ATTEMPTS,
    status' = "sending", prev' = status,
    attempt' = attempt + 1,
    rail' = rail.set(attempt + 1, "inflight"),
    debits' = debits,
  }

  // Rail: an in-flight attempt settles, sent or failed. Nobody is told yet.
  action settle(a: int, outcome: str): bool = all {
    rail.get(a) == "inflight",
    rail' = rail.set(a, outcome),
    status' = status, prev' = status, attempt' = attempt, debits' = debits,
  }

  // Rail callback or reconcile poll: reports a settled attempt. Retries and
  // late deliveries of old attempts are allowed.
  action report(a: int): bool = {
    val outcome = rail.get(a)
    val current = not(ATTEMPT_GUARD) or a == attempt
    val target =
      if (status == "sending" and current and outcome == "sent") "paid"
      else if (status == "sending" and current and outcome == "failed") "approved"
      else status
    all {
      outcome == "sent" or outcome == "failed",
      status' = target, prev' = status,
      attempt' = attempt, rail' = rail, debits' = debits,
    }
  }

  // Every branch of `step` is a named action, so replayers can dispatch on mbt::actionTaken.
  action step = any {
    approve,
    reject,
    pay,
    nondet a = ATTEMPTS.oneOf()
    nondet o = Set("sent", "failed").oneOf()
    settle(a, o),
    nondet a = ATTEMPTS.oneOf()
    report(a),
  }

  val sentCount = ATTEMPTS.filter(a => rail.get(a) == "sent").size()
  val noDoubleSend = sentCount <= 1
  val paidImpliesConfirmed = status == "paid" implies rail.get(attempt) == "sent"
  val rejectedNeverSent = status == "rejected" implies sentCount == 0
    and ATTEMPTS.forall(a => rail.get(a) != "inflight")
  val debitMatches =
    debits == (if (Set("approved", "sending", "paid").contains(status)) 1 else 0)
  val allowedTransition = prev == status or ALLOWED.contains((prev, status))
  val safe = noDoubleSend and paidImpliesConfirmed and rejectedNeverSent
    and debitMatches and allowedTransition
}

module fixed {
  import payouts(ATTEMPT_GUARD = true, SENDING_GUARD = true).*
}

module buggyStale {
  import payouts(ATTEMPT_GUARD = false, SENDING_GUARD = true).*
}

module buggyReject {
  import payouts(ATTEMPT_GUARD = true, SENDING_GUARD = false).*
}
