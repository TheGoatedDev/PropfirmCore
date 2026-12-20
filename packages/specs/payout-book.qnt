// Spec: Payouts on a funded freeze-until-approved account, with the broker
// bridge, ingest snapshots, disputes and the admin's mark-paid.
// Consumers: apps/api/src/modules/payouts/payout-book.replay.int.test.ts (TS).
// Invariant: the trader never takes more than their split of the profit, each
// payout leaves the broker at most once, money deposited back is never marked
// paid, no cash leaves while the payment is disputed or the account failed,
// what left the broker always matches each payout's status,
// the broker is frozen exactly while a payout is pending, and the book never
// shows a broker state from before the last withdraw or deposit.
//
// Money is in units above the start balance; the split is 1/2.
// `fixed` is the real design. Each `buggy_*` module drops one guard and must
// violate `safe`; CI fails if one does not, because then `safe` checks nothing.
module payoutBook {
  const RESERVE_FIX: bool    // approved and paid count as withdrawn, not reserved
  const STALE_GUARD: bool    // older snapshots are dropped; approve and reject move the mark
  const PAY_LOCK: bool       // mark-paid waits on the payout row lock
  const STABLE_KEY: bool     // one key per payout move, so the broker drops a repeat
  const APPROVE_GUARD: bool  // approve re-checks the dispute and the account status
  const FREEZE_COUNT: bool   // unfreeze only when no other payout is pending
  const INTENT: bool         // approve commits `withdrawing` before the bridge call

  pure val IDS = Set(1, 2)
  pure val AMOUNTS = Set(1, 2, 3)
  pure val MOVES = Set(-2, 2)
  pure val OUT = Set("approved", "paid")
  pure val HELD = Set("pending", "withdrawing")  // reserved, and the broker frozen
  pure val NO_MONEY = Set("none", "pending", "rejected")

  var status: int -> str     // none | pending | withdrawing | approved | paid | rejected
  var amount: int -> int
  var book: int              // our equity above start
  var broker: int            // the broker's equity above start
  var frozen: bool           // the broker refuses trading
  var disputed: bool
  var active: bool
  var locked: int            // payout whose approved reject is depositing; 0 = none
  var lateWrite: bool        // a mark-paid that will land behind that reject
  var moved: Set[(int, str)]  // keyed moves the broker has applied
  var withdraws: int -> int  // withdraws the broker applied, per payout
  var deposits: int -> int   // deposits the broker applied, per payout
  var snaps: int -> int      // snapshots taken: broker time -> broker equity
  var clock: int
  var mark: int              // trading_accounts.last_snapshot_at
  var bookAt: int            // the broker time the book reflects
  var lastMove: int          // time of the last withdraw or deposit
  var movedBy: str           // what made it: none | approve | reject
  var overpaid: bool
  var cashBlocked: bool
  var paidRedeposited: bool
  var witnessed: Set[str]    // rare cases the run reached, for the witnesses below

  def total(ok: str => bool, except: int): int =
    IDS.fold(0, (n, i) => if (i != except and ok(status.get(i))) n + amount.get(i) else n)
  def withdrawn: int = total(s => OUT.contains(s), 0)

  // Twice what the trader may still take, leaving payout `except` out.
  def avail2(except: int): int = {
    val pending = total(s => HELD.contains(s), except)
    val v = if (RESERVE_FIX) book - withdrawn - 2 * pending
            else book - 2 * (pending + total(s => s == "approved", except))
    if (v > 0) v else 0
  }

  def mayPay: bool = active and not(disputed)
  def approveOk(i: int): bool =
    (not(APPROVE_GUARD) or mayPay) and 2 * amount.get(i) <= avail2(i)
  def staysFrozen(i: int): bool =
    FREEZE_COUNT and IDS.exists(j => j != i and HELD.contains(status.get(j)))
  // A keyed move lands once; without stable moved every try lands.
  def lands(k: (int, str)): bool = not(STABLE_KEY) or not(moved.contains(k))

  action init = all {
    status' = IDS.mapBy(_ => "none"),
    amount' = IDS.mapBy(_ => 0),
    book' = 6, broker' = 6,
    frozen' = false, disputed' = false, active' = true,
    locked' = 0, lateWrite' = false,
    moved' = Set(), withdraws' = IDS.mapBy(_ => 0), deposits' = IDS.mapBy(_ => 0),
    snaps' = Map(), clock' = 0, mark' = 0, bookAt' = 0, lastMove' = 0, movedBy' = "none",
    overpaid' = false, cashBlocked' = false, paidRedeposited' = false,
    witnessed' = Set(),
  }

  action keepBook = all {
    book' = book, clock' = clock, mark' = mark, bookAt' = bookAt,
    lastMove' = lastMove, movedBy' = movedBy, overpaid' = overpaid, cashBlocked' = cashBlocked,
  }
  action keepBroker = all {
    broker' = broker, moved' = moved, withdraws' = withdraws, deposits' = deposits, snaps' = snaps,
  }
  action keepAccount = all { disputed' = disputed, active' = active }
  action keepWitness = all { witnessed' = witnessed }
  action keepLock = all { locked' = locked, lateWrite' = lateWrite, paidRedeposited' = paidRedeposited }

  // Trader: asks for `a`; refused unless funded, undisputed and covered.
  action request(i: int, a: int): bool = {
    val ok = mayPay and 2 * a <= avail2(0)
    // How far the ask is from the limit, against what approved payouts took out.
    // Within that margin, any slip in counting approved payouts flips `ok`.
    val gap = 2 * a - avail2(0)
    val out = total(s => s == "approved", 0)
    val edge = mayPay and out > 0 and -out < gap and gap <= out
    all {
      locked == 0, status.get(i) == "none",
      status' = if (ok) status.set(i, "pending") else status,
      amount' = if (ok) amount.set(i, a) else amount,
      frozen' = (frozen or ok),
      witnessed' = if (not(edge)) witnessed
                   else if (ok) witnessed.union(Set("limitOk"))
                   else witnessed.union(Set("limitOver")),
      keepBook, keepBroker, keepAccount, keepLock,
    }
  }

  // Admin: approve. With INTENT it commits `withdrawing` first and finish
  // moves the money; without, it withdraws and commits in one go.
  action approve(i: int): bool = {
    val ok = approveOk(i)
    val a = amount.get(i)
    // Over half the gross profit (book plus withdrawn) is taken or on its way out.
    val takes = 2 * (withdrawn + total(s => s == "withdrawing", i) + a) > book + withdrawn
    all {
      locked == 0, status.get(i) == "pending",
      overpaid' = (overpaid or (ok and takes)),
      cashBlocked' = (cashBlocked or (ok and not(mayPay))),
      if (INTENT) all {
        status' = if (ok) status.set(i, "withdrawing") else status,
        frozen' = frozen,
        book' = book, clock' = clock, mark' = mark, bookAt' = bookAt, lastMove' = lastMove, movedBy' = movedBy,
        keepBroker, keepWitness,
      } else moveOut(i, ok),
      amount' = amount,
      keepAccount, keepLock,
    }
  }

  // Withdraw at the broker, debit the book and commit `approved`.
  action moveOut(i: int, ok: bool): bool = {
    val a = amount.get(i)
    val k = (i, "withdraw")
    all {
      status' = if (ok) status.set(i, "approved") else status,
      book' = if (ok) book - a else book,
      broker' = (if (ok and lands(k)) broker - a else broker),
      moved' = if (ok) moved.union(Set(k)) else moved,
      withdraws' = (if (ok and lands(k)) withdraws.setBy(i, n => n + 1) else withdraws),
      deposits' = deposits, snaps' = snaps,
      frozen' = if (ok) staysFrozen(i) else frozen,
      clock' = if (ok) clock + 1 else clock,
      mark' = (if (ok and STALE_GUARD) clock + 1 else mark),
      bookAt' = if (ok) clock + 1 else bookAt,
      lastMove' = if (ok) clock + 1 else lastMove,
      movedBy' = if (ok) "approve" else movedBy,
      witnessed' = (if (ok and not(lands(k))) witnessed.union(Set("deduped")) else witnessed),
    }
  }

  // Admin retry or the sweeper: finish a `withdrawing` payout. The decision is
  // made, so coverage is not checked again; the keyed withdraw lands once.
  action finish(i: int): bool = all {
    INTENT, locked == 0, status.get(i) == "withdrawing",
    moveOut(i, true),
    amount' = amount, overpaid' = overpaid, cashBlocked' = cashBlocked,
    keepAccount, keepLock,
  }

  // Environment: the broker applied the withdraw, then our commit was lost
  // (a crash, or a timeout after the broker acted).
  action approveLostCommit(i: int): bool = {
    val k = (i, "withdraw")
    all {
      locked == 0,
      if (INTENT) status.get(i) == "withdrawing" else (status.get(i) == "pending" and approveOk(i)),
      broker' = if (lands(k)) broker - amount.get(i) else broker,
      moved' = moved.union(Set(k)),
      withdraws' = if (lands(k)) withdraws.setBy(i, n => n + 1) else withdraws,
      deposits' = deposits, snaps' = snaps,
      status' = status, amount' = amount, frozen' = frozen,
      keepBook, keepAccount, keepLock, keepWitness,
    }
  }

  // Admin: reject a `withdrawing` payout. The withdraw may have landed, so
  // send it (keyed) and then the keyed deposit: the broker nets to zero.
  action rejectWithdrawing(i: int): bool = {
    val a = amount.get(i)
    val w = (i, "withdraw")
    val d = (i, "deposit")
    all {
      INTENT, locked == 0, status.get(i) == "withdrawing",
      status' = status.set(i, "rejected"),
      amount' = amount,
      broker' = broker - (if (lands(w)) a else 0) + (if (lands(d)) a else 0),
      moved' = moved.union(Set(w, d)),
      withdraws' = if (lands(w)) withdraws.setBy(i, n => n + 1) else withdraws,
      deposits' = if (lands(d)) deposits.setBy(i, n => n + 1) else deposits,
      snaps' = snaps,
      frozen' = staysFrozen(i),
      book' = book,
      clock' = clock + 1,
      mark' = if (STALE_GUARD) clock + 1 else mark,
      bookAt' = clock + 1,
      lastMove' = clock + 1,
      movedBy' = "reject",
      overpaid' = overpaid, cashBlocked' = cashBlocked,
      witnessed' = (if (moved.contains(w)) witnessed.union(Set("rescued")) else witnessed),
      keepAccount, keepLock,
    }
  }

  // Admin: reject a pending payout; nothing left the book.
  action rejectPending(i: int): bool = all {
    locked == 0, status.get(i) == "pending",
    status' = status.set(i, "rejected"),
    amount' = amount,
    frozen' = staysFrozen(i),
    keepBook, keepBroker, keepAccount, keepLock, keepWitness,
  }

  // Admin: reject an approved payout. It holds the payout lock while the
  // broker deposits back, and commits in rejectEnd.
  action rejectBegin(i: int): bool = {
    val k = (i, "deposit")
    all {
      locked == 0, status.get(i) == "approved",
      locked' = i,
      broker' = if (lands(k)) broker + amount.get(i) else broker,
      moved' = moved.union(Set(k)),
      withdraws' = withdraws, snaps' = snaps,
      deposits' = if (lands(k)) deposits.setBy(i, n => n + 1) else deposits,
      lateWrite' = lateWrite, paidRedeposited' = paidRedeposited,
      status' = status, amount' = amount, frozen' = frozen,
      keepBook, keepAccount, keepWitness,
    }
  }

  action rejectEnd: bool = all {
    locked != 0,
    status' = status.set(locked, if (lateWrite) "paid" else "rejected"),
    amount' = amount,
    book' = book + amount.get(locked),
    clock' = clock + 1,
    mark' = if (STALE_GUARD) clock + 1 else mark,
    bookAt' = clock + 1,
    lastMove' = clock + 1,
    movedBy' = "reject",
    overpaid' = overpaid, cashBlocked' = cashBlocked,
    locked' = 0, lateWrite' = false,
    paidRedeposited' = (paidRedeposited or lateWrite),
    frozen' = frozen,
    keepBroker, keepAccount,
    // The race is reached once the reject it raced has committed.
    witnessed' = if (witnessed.contains("racing")) witnessed.union(Set("raced")) else witnessed,
  }

  // Admin: cash sent by hand. Waits on a reject that holds the lock; without
  // the lock it read `approved` and its write lands after the reject.
  action markPaid(i: int): bool = all {
    (locked == 0 or locked == i),
    status' = (if (locked == 0 and status.get(i) == "approved") status.set(i, "paid") else status),
    lateWrite' = (lateWrite or (locked == i and not(PAY_LOCK))),
    witnessed' = if (locked == i) witnessed.union(Set("racing")) else witnessed,
    amount' = amount, frozen' = frozen, locked' = locked, paidRedeposited' = paidRedeposited,
    keepBook, keepBroker, keepAccount,
  }

  // Broker: the market moves the broker's equity.
  action trade(d: int): bool = all {
    locked == 0,
    broker' = broker + d,
    moved' = moved, withdraws' = withdraws, deposits' = deposits, snaps' = snaps,
    status' = status, amount' = amount, frozen' = frozen,
    keepBook, keepAccount, keepLock, keepWitness,
  }

  // Broker: takes a snapshot now; it is delivered later, maybe more than once.
  action takeSnapshot: bool = all {
    locked == 0,
    snaps' = snaps.put(clock, broker),
    clock' = clock + 1,
    book' = book, mark' = mark, bookAt' = bookAt, lastMove' = lastMove, movedBy' = movedBy,
    overpaid' = overpaid, cashBlocked' = cashBlocked,
    broker' = broker, moved' = moved, withdraws' = withdraws, deposits' = deposits,
    status' = status, amount' = amount, frozen' = frozen,
    keepAccount, keepLock, keepWitness,
  }

  // Ingest: settles the snapshot taken at `at`, unless an older one than the mark.
  action deliver(at: int): bool = {
    val fresh = not(STALE_GUARD) or at >= mark
    all {
      locked == 0, snaps.keys().contains(at),
      book' = if (fresh) snaps.get(at) else book,
      mark' = if (fresh) at else mark,
      bookAt' = if (fresh) at else bookAt,
      // The newest snapshot taken, but from before the last money move: only
      // the mark that approve and reject set can drop it.
      witnessed' = if (fresh) witnessed
                   else if (at < lastMove and snaps.keys().forall(k => k <= at))
                     witnessed.union(Set("stale", if (movedBy == "approve") "preApprove" else "preReject"))
                   else witnessed.union(Set("stale")),
      clock' = clock, lastMove' = lastMove, movedBy' = movedBy,
      overpaid' = overpaid, cashBlocked' = cashBlocked,
      status' = status, amount' = amount, frozen' = frozen,
      keepBroker, keepAccount, keepLock,
    }
  }

  // Provider: the payment is disputed, or the dispute is won.
  action dispute: bool = all {
    locked == 0, not(disputed),
    disputed' = true, active' = active,
    status' = status, amount' = amount, frozen' = frozen,
    keepBook, keepBroker, keepLock, keepWitness,
  }
  action disputeWon: bool = all {
    locked == 0, disputed,
    disputed' = false, active' = active,
    status' = status, amount' = amount, frozen' = frozen,
    keepBook, keepBroker, keepLock, keepWitness,
  }

  // Rules or an admin fail the account.
  action failAccount: bool = all {
    locked == 0, active,
    active' = false, disputed' = disputed,
    status' = status, amount' = amount, frozen' = frozen,
    keepBook, keepBroker, keepLock, keepWitness,
  }

  // Every branch of `step` is a named action, so replayers can dispatch on mbt::actionTaken.
  action step = any {
    nondet i = IDS.oneOf()
    nondet a = AMOUNTS.oneOf()
    request(i, a),
    nondet i = IDS.oneOf()
    approve(i),
    nondet i = IDS.oneOf()
    finish(i),
    nondet i = IDS.oneOf()
    approveLostCommit(i),
    nondet i = IDS.oneOf()
    rejectWithdrawing(i),
    nondet i = IDS.oneOf()
    rejectPending(i),
    nondet i = IDS.oneOf()
    rejectBegin(i),
    rejectEnd,
    nondet i = IDS.oneOf()
    markPaid(i),
    nondet d = MOVES.oneOf()
    trade(d),
    takeSnapshot,
    nondet at = 0.to(12).oneOf()
    deliver(at),
    dispute,
    disputeWon,
    failAccount,
  }

  val noOverpay = not(overpaid)
  val withdrawOnce = IDS.forall(i => withdraws.get(i) <= 1)
  val paidNotRedeposited = not(paidRedeposited)
  val noCashWhileBlocked = not(cashBlocked)
  val frozenIffPending =
    locked == 0 implies (frozen == IDS.exists(i => HELD.contains(status.get(i))))
  // What left the broker for each payout matches its status: nothing for an
  // open or rejected one, exactly once for an approved or paid one.
  val moneyMatches = IDS.forall(i => locked == i or {
    val net = withdraws.get(i) - deposits.get(i)
    if (NO_MONEY.contains(status.get(i))) net == 0
    else if (OUT.contains(status.get(i))) net == 1
    else net == 0 or net == 1
  })
  val bookNotStale = bookAt >= lastMove
  val safe = noOverpay and withdrawOnce and paidNotRedeposited
    and noCashWhileBlocked and frozenIffPending and bookNotStale and moneyMatches

  // Witnesses: `traces` asks the simulator to break these, so the replay
  // gets a trace with each rare case. They are not safety properties.
  val witnessRaced = not(witnessed.contains("raced"))
  val witnessStale = not(witnessed.contains("stale"))
  val witnessDeduped = not(witnessed.contains("deduped"))
  val witnessRescued = not(witnessed.contains("rescued"))
  val witnessLimitOk = not(witnessed.contains("limitOk"))
  val witnessLimitOver = not(witnessed.contains("limitOver"))
  val witnessPreApprove = not(witnessed.contains("preApprove"))
  val witnessPreReject = not(witnessed.contains("preReject"))
}

module fixed {
  import payoutBook(RESERVE_FIX = true, STALE_GUARD = true, PAY_LOCK = true,
    STABLE_KEY = true, APPROVE_GUARD = true, FREEZE_COUNT = true, INTENT = true).*
}

// verify-only: the overpay needs six exact steps, past random simulation;
// Apalache finds it, and packages/domain/src/payout.property.test.ts covers it too.
module buggy_reserve {
  import payoutBook(RESERVE_FIX = false, STALE_GUARD = true, PAY_LOCK = true,
    STABLE_KEY = true, APPROVE_GUARD = true, FREEZE_COUNT = true, INTENT = true).*
}

module buggy_stale {
  import payoutBook(RESERVE_FIX = true, STALE_GUARD = false, PAY_LOCK = true,
    STABLE_KEY = true, APPROVE_GUARD = true, FREEZE_COUNT = true, INTENT = true).*
}

module buggy_lock {
  import payoutBook(RESERVE_FIX = true, STALE_GUARD = true, PAY_LOCK = false,
    STABLE_KEY = true, APPROVE_GUARD = true, FREEZE_COUNT = true, INTENT = true).*
}

module buggy_key {
  import payoutBook(RESERVE_FIX = true, STALE_GUARD = true, PAY_LOCK = true,
    STABLE_KEY = false, APPROVE_GUARD = true, FREEZE_COUNT = true, INTENT = true).*
}

module buggy_guard {
  import payoutBook(RESERVE_FIX = true, STALE_GUARD = true, PAY_LOCK = true,
    STABLE_KEY = true, APPROVE_GUARD = false, FREEZE_COUNT = true, INTENT = true).*
}

module buggy_freeze {
  import payoutBook(RESERVE_FIX = true, STALE_GUARD = true, PAY_LOCK = true,
    STABLE_KEY = true, APPROVE_GUARD = true, FREEZE_COUNT = false, INTENT = true).*
}

module buggy_intent {
  import payoutBook(RESERVE_FIX = true, STALE_GUARD = true, PAY_LOCK = true,
    STABLE_KEY = true, APPROVE_GUARD = true, FREEZE_COUNT = true, INTENT = false).*
}
