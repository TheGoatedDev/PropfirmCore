// Spec: a User's KYC status under a hosted provider: Verify identity, signed
// webhooks retried in any order, and the admin override.
// Consumers: apps/api/src/modules/kyc/kyc.replay.int.test.ts (TS).
// Invariant: a provider event never undoes a later one from the same session,
// and once an admin sets the status no provider event moves it until the
// trader starts a new check.
//
// `fixed` is the real design. Each `buggy_*` module drops one guard and must
// violate `safe`; CI fails if one does not, because then `safe` checks nothing.
module kyc {
  const ORDER: bool      // drop an event older than the last one applied
  const CLEAR_REF: bool  // the admin override clears the provider session

  pure val EVENT_STATUSES = Set("pending", "requires_input", "verified", "rejected", "none")
  pure val FINAL = Set("verified", "rejected")
  pure val BLOCKS_START = Set("verified", "rejected", "pending")

  var status: str
  var ref: int                    // the User's provider session; 0 = none
  var startedAt: int
  var updatedAt: int
  var clock: int
  var nextSession: int
  var open: int                   // the session the trader is in at the provider
  var sent: Set[(int, int, str)]  // events sent: (session, time, status)
  var lastApplied: int            // newest event time applied since the last start
  var regressed: bool
  var adminSet: bool              // the admin wrote last, with no start since
  var overridden: bool
  var orderDropped: bool         // witness: an older event was dropped

  action init = all {
    status' = "none", ref' = 0, startedAt' = 0, updatedAt' = 0,
    clock' = 1, nextSession' = 1, open' = 0, sent' = Set(),
    lastApplied' = 0, regressed' = false, adminSet' = false, overridden' = false,
    orderDropped' = false,
  }

  // Trader: Verify identity opens a session, or resumes the User's one.
  action start: bool = {
    val s = if (ref != 0) ref else nextSession
    all {
      not(BLOCKS_START.contains(status)),
      ref' = s,
      nextSession' = if (ref != 0) nextSession else nextSession + 1,
      open' = s,
      startedAt' = clock, updatedAt' = clock, clock' = clock + 1,
      lastApplied' = clock, adminSet' = false,
      status' = status, sent' = sent, regressed' = regressed, overridden' = overridden,
      orderDropped' = orderDropped,
    }
  }

  // Provider: the session the trader is in sends an event now.
  action providerEvent(st: str): bool = all {
    open != 0,
    sent' = sent.union(Set((open, clock, st))),
    clock' = clock + 1,
    status' = status, ref' = ref, startedAt' = startedAt, updatedAt' = updatedAt,
    nextSession' = nextSession, open' = open, lastApplied' = lastApplied,
    regressed' = regressed, adminSet' = adminSet, overridden' = overridden,
    orderDropped' = orderDropped,
  }

  // Webhook: one sent event arrives, first time or a retry, in any order.
  action deliver(s: int, at: int, st: str): bool = {
    val applies = ref != 0 and s == ref and at >= startedAt
      and (not(ORDER) or at >= updatedAt) and not(FINAL.contains(status))
    all {
      sent.contains((s, at, st)),
      status' = if (applies) st else status,
      ref' = if (applies and st == "none") 0 else ref,
      updatedAt' = if (applies) (if (ORDER) at else clock) else updatedAt,
      clock' = clock + 1,
      lastApplied' = if (applies and at > lastApplied) at else lastApplied,
      regressed' = (regressed or (applies and at < lastApplied)),
      overridden' = (overridden or (applies and adminSet)),
      startedAt' = startedAt, nextSession' = nextSession, open' = open,
      sent' = sent, adminSet' = adminSet,
      orderDropped' = (orderDropped or (ORDER and ref != 0 and s == ref
        and at >= startedAt and at < updatedAt and not(FINAL.contains(status)))),
    }
  }

  // Admin: sets verified or none, whatever the provider says.
  action admin(verified: bool): bool = all {
    status' = if (verified) "verified" else "none",
    ref' = if (CLEAR_REF) 0 else ref,
    startedAt' = if (CLEAR_REF) 0 else startedAt,
    updatedAt' = clock, clock' = clock + 1,
    lastApplied' = clock, adminSet' = true,
    nextSession' = nextSession, open' = open, sent' = sent,
    regressed' = regressed, overridden' = overridden,
    orderDropped' = orderDropped,
  }

  // Every branch of `step` is a named action, so replayers can dispatch on mbt::actionTaken.
  action step = any {
    start,
    nondet st = EVENT_STATUSES.oneOf()
    providerEvent(st),
    nondet e = sent.oneOf()
    deliver(e._1, e._2, e._3),
    nondet v = Set(true, false).oneOf()
    admin(v),
  }

  val noRegress = not(regressed)
  val adminWins = not(overridden)
  val safe = noRegress and adminWins

  // Witnesses: `traces` asks the simulator to break these, so the replay
  // gets a trace with each rare case. They are not safety properties.
  val witnessOrderDrop = not(orderDropped)
}

module fixed {
  import kyc(ORDER = true, CLEAR_REF = true).*
}

module buggy_order {
  import kyc(ORDER = false, CLEAR_REF = true).*
}

module buggy_clear {
  import kyc(ORDER = true, CLEAR_REF = false).*
}
