// Spec: the core ↔ MT5 bridge ↔ MT5 server protocol for one trading account.
// Consumers: apps/api/src/modules/ingest/bridge.replay.int.test.ts (TS, the close
// outbox) and apps/mt5-bridge-py/tests/test_bridge_replay.py (Python, the bridge).
// Invariant: each withdraw or deposit changes the MT5 balance at most once, and
// exactly once when the core saw it succeed; the account has one MT5 user whose
// password the core holds; a breach close leaves the outbox only once MT5 has no
// such open position; and a frozen account cannot trade on MT5.
//
// The core sends one bridge message at a time, up to 3 attempts. An attempt can
// fail before the bridge sees it, or the bridge can apply it and the response is
// lost. A message the core gave up on can be sent again later (an admin approves
// again) with the same id. The bridge keeps no state: it looks in MT5 before it
// acts (the deal comment for money, the accountId on the user for provision).
//
// `fixed` is the real design. `buggy` makes the bridge act without looking and
// must violate `safe`; CI fails if it does not, because then `safe` checks nothing.
module bridge {
  const LOOK_FIRST: bool

  // Bridge message ids and their action. Ids are stable per operation.
  pure val KIND: int -> str = Map(
    1 -> "provision",
    2 -> "withdraw",
    3 -> "deposit",
    4 -> "freeze",
    5 -> "unfreeze",
  )
  pure val MSGS = KIND.keys()
  pure val MONEY = Set(2, 3)
  pure val POSITIONS = Set(1, 2)
  pure val MAX_ATTEMPTS = 3
  pure val START_BALANCE = 100
  pure val AMOUNT = 10

  // MT5 server
  var mt5Users: int              // MT5 users carrying this account's id
  var mt5Password: int           // version of the current password, 0 = none
  var mt5Balance: int
  var mt5Deals: Set[int]         // message ids written in balance deal comments
  var mt5TradeDisabled: bool
  var mt5Open: Set[int]          // open position ids
  var everOpened: Set[int]

  // Core
  var current: int               // message being sent, 0 = idle
  var attempts: int
  var sent: Set[int]
  var acked: Set[int]            // messages the core saw succeed
  var failed: Set[int]           // messages the core gave up on
  var reachedBridge: Set[int]    // messages the bridge received at least once
  var coreProvisioned: bool
  var corePassword: int
  var coreFrozen: bool
  var outbox: Set[int]           // pending closes, by position id
  var enqueued: Set[int]         // positions ever put in the outbox

  // Spec-only bookkeeping
  var applied: int -> int        // how many times MT5 applied each money message

  action init = all {
    mt5Users' = 0, mt5Password' = 0, mt5Balance' = 0, mt5Deals' = Set(),
    mt5TradeDisabled' = false, mt5Open' = Set(), everOpened' = Set(),
    current' = 0, attempts' = 0, sent' = Set(), acked' = Set(), failed' = Set(),
    reachedBridge' = Set(), coreProvisioned' = false, corePassword' = 0,
    coreFrozen' = false, outbox' = Set(), enqueued' = Set(),
    applied' = MSGS.mapBy(_ => 0),
  }

  action keepMt5 = all {
    mt5Users' = mt5Users, mt5Password' = mt5Password, mt5Balance' = mt5Balance,
    mt5Deals' = mt5Deals, mt5TradeDisabled' = mt5TradeDisabled,
  }
  action keepCore = all {
    current' = current, attempts' = attempts, sent' = sent, acked' = acked,
    failed' = failed, reachedBridge' = reachedBridge, coreProvisioned' = coreProvisioned,
    corePassword' = corePassword, coreFrozen' = coreFrozen,
  }

  // Core: starts sending a new message. Provision comes first; unfreeze follows freeze.
  pure def mayStart(m: int, s: Set[int], prov: bool, frozen: bool): bool = {
    val k = KIND.get(m)
    not(s.contains(m)) and (
      if (k == "provision") true
      else if (k == "unfreeze") prov and frozen
      else prov
    )
  }

  action coreSends(m: int): bool = all {
    current == 0,
    mayStart(m, sent, coreProvisioned, coreFrozen),
    current' = m, attempts' = 0, sent' = sent.union(Set(m)),
    acked' = acked, failed' = failed, reachedBridge' = reachedBridge,
    coreProvisioned' = coreProvisioned, corePassword' = corePassword, coreFrozen' = coreFrozen,
    keepMt5,
    mt5Open' = mt5Open, everOpened' = everOpened, outbox' = outbox, enqueued' = enqueued,
    applied' = applied,
  }

  // Core: sends a message it gave up on again, with the same id.
  action coreResends(m: int): bool = all {
    current == 0,
    failed.contains(m),
    current' = m, attempts' = 0, failed' = failed.exclude(Set(m)),
    sent' = sent, acked' = acked, reachedBridge' = reachedBridge,
    coreProvisioned' = coreProvisioned, corePassword' = corePassword, coreFrozen' = coreFrozen,
    keepMt5,
    mt5Open' = mt5Open, everOpened' = everOpened, outbox' = outbox, enqueued' = enqueued,
    applied' = applied,
  }

  // One attempt at the current message. `reached`: the bridge got it and acted.
  // `lost`: the response never came back, so the core counts a failure.
  action attempt(reached: bool, lost: bool): bool = {
    val m = current
    val k = KIND.get(m)
    val userExists = LOOK_FIRST and mt5Users > 0
    val dealNew = not(LOOK_FIRST) or not(mt5Deals.contains(m))
    val moves = reached and MONEY.contains(m) and dealNew
    val ok = reached and not(lost)
    val newPassword = if (reached and k == "provision") mt5Password + 1 else mt5Password
    val gaveUp = not(ok) and attempts + 1 == MAX_ATTEMPTS
    all {
      current != 0,
      mt5Users' = if (reached and k == "provision" and not(userExists)) mt5Users + 1 else mt5Users,
      mt5Password' = newPassword,
      mt5Balance' =
        if (reached and k == "provision" and not(userExists)) START_BALANCE
        else if (moves and k == "withdraw") mt5Balance - AMOUNT
        else if (moves and k == "deposit") mt5Balance + AMOUNT
        else mt5Balance,
      mt5Deals' = if (moves) mt5Deals.union(Set(m)) else mt5Deals,
      mt5TradeDisabled' =
        if (reached and k == "freeze") true
        else if (reached and k == "unfreeze") false
        else mt5TradeDisabled,
      applied' = if (moves) applied.setBy(m, n => n + 1) else applied,
      reachedBridge' = if (reached) reachedBridge.union(Set(m)) else reachedBridge,
      acked' = if (ok) acked.union(Set(m)) else acked,
      coreProvisioned' = (coreProvisioned or (ok and k == "provision")),
      corePassword' = if (ok and k == "provision") newPassword else corePassword,
      coreFrozen' =
        if (ok and k == "freeze") true
        else if (ok and k == "unfreeze") false
        else coreFrozen,
      current' = if (ok or gaveUp) 0 else m,
      attempts' = if (ok or gaveUp) 0 else attempts + 1,
      failed' = if (gaveUp) failed.union(Set(m)) else failed,
      sent' = sent,
      mt5Open' = mt5Open, everOpened' = everOpened, outbox' = outbox, enqueued' = enqueued,
    }
  }

  // Trader: opens a new position on MT5 (refused while trading is disabled).
  action traderOpens(p: int): bool = all {
    mt5Users > 0, not(mt5TradeDisabled), not(everOpened.contains(p)),
    mt5Open' = mt5Open.union(Set(p)), everOpened' = everOpened.union(Set(p)),
    keepMt5, keepCore, outbox' = outbox, enqueued' = enqueued, applied' = applied,
  }

  // Trader: closes a position on MT5.
  action traderCloses(p: int): bool = all {
    mt5Open.contains(p), not(mt5TradeDisabled),
    mt5Open' = mt5Open.exclude(Set(p)), everOpened' = everOpened,
    keepMt5, keepCore, outbox' = outbox, enqueued' = enqueued, applied' = applied,
  }

  // Core: a settle finds a breach on an open position and, in the same
  // transaction, puts its close in the outbox.
  action breach(p: int): bool = all {
    mt5Open.contains(p), not(enqueued.contains(p)),
    outbox' = outbox.union(Set(p)), enqueued' = enqueued.union(Set(p)),
    mt5Open' = mt5Open, everOpened' = everOpened,
    keepMt5, keepCore, applied' = applied,
  }

  // Core outbox worker: one attempt at a pending close. The bridge closes the
  // position if it is open and answers 2xx either way; the row goes on 2xx only.
  action sendClose(p: int, reached: bool, lost: bool): bool = all {
    outbox.contains(p),
    mt5Open' = if (reached) mt5Open.exclude(Set(p)) else mt5Open,
    outbox' = if (reached and not(lost)) outbox.exclude(Set(p)) else outbox,
    enqueued' = enqueued, everOpened' = everOpened,
    keepMt5, keepCore, applied' = applied,
  }

  // Bridge: restarts and loses its cache. It keeps no other state.
  action bridgeRestarts: bool = all {
    keepMt5, keepCore,
    mt5Open' = mt5Open, everOpened' = everOpened, outbox' = outbox, enqueued' = enqueued,
    applied' = applied,
  }

  // Every branch of `step` is a named action, so replayers can dispatch on mbt::actionTaken.
  action step = any {
    nondet m = MSGS.oneOf()
    coreSends(m),
    nondet m = MSGS.oneOf()
    coreResends(m),
    nondet reached = Bool.oneOf()
    nondet lost = Bool.oneOf()
    attempt(reached, lost),
    nondet p = POSITIONS.oneOf()
    traderOpens(p),
    nondet p = POSITIONS.oneOf()
    traderCloses(p),
    nondet p = POSITIONS.oneOf()
    breach(p),
    nondet p = POSITIONS.oneOf()
    nondet reached = Bool.oneOf()
    nondet lost = Bool.oneOf()
    sendClose(p, reached, lost),
    bridgeRestarts,
  }

  val balanceOnce = MONEY.forall(m =>
    applied.get(m) <= 1 and (acked.contains(m) implies applied.get(m) == 1))
  val oneUserPerAccount = mt5Users <= 1
  val credentialsWork = coreProvisioned implies corePassword == mt5Password
  val closeNotDropped = enqueued.forall(p => outbox.contains(p) or not(mt5Open.contains(p)))
  // An unfreeze that reached MT5 but was never acknowledged leaves the core
  // frozen and MT5 trading; reconcile reports it. The claim stops there.
  val freezeHolds = (coreFrozen and not(reachedBridge.contains(5))) implies mt5TradeDisabled
  val safe = balanceOnce and oneUserPerAccount and credentialsWork
    and closeNotDropped and freezeHolds
}

module fixed {
  import bridge(LOOK_FIRST = true).*
}

module buggy {
  import bridge(LOOK_FIRST = false).*
}

