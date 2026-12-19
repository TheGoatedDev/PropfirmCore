"""Pushes MT5 to the core: each deal as a fill when it happens, and a snapshot
of every linked user on a timer. Fills the core could not take yet wait in
memory and go first on the next tick; reconcile backfills after a restart."""

import asyncio
import logging
from collections.abc import Callable
from datetime import UTC, datetime

from contracts.models import Fill
from opentelemetry import trace

from mt5_bridge.modules.mt5.client import Mt5Client, Mt5Deal, Mt5User
from mt5_bridge.telemetry import tracer

from .core import CoreIngest, IngestRefused, Outcome
from .mapping import SymbolClasses, to_fill, to_snapshot

log = logging.getLogger(__name__)


class Feed:
    def __init__(
        self,
        client: Mt5Client,
        core: CoreIngest,
        *,
        server: str,
        currency: str,
        classes: SymbolClasses,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self.client = client
        self.core = core
        self.server = server
        self.currency = currency
        self.classes = classes
        self.now = now
        # (account id, fill) the core has not accepted yet, oldest first.
        self.pending: list[tuple[str, Fill]] = []
        # Fill ids the core accepted since start. Reconcile counts the others as missed.
        # shortcut: grows with every deal; cap it once one bridge sees millions a run.
        self.sent: set[str] = set()
        self._lock = asyncio.Lock()
        self._loop: asyncio.AbstractEventLoop | None = None

    def start(self) -> None:
        """Subscribe to MT5 deals. Call from the event loop."""
        self._loop = asyncio.get_running_loop()
        self.client.subscribe_deals(self._on_deal)

    def _on_deal(self, deal: Mt5Deal) -> None:
        # MT5 calls this from its own thread.
        loop = self._loop
        if loop is not None:
            asyncio.run_coroutine_threadsafe(self.deal(deal), loop)

    async def deal(self, deal: Mt5Deal) -> None:
        """One MT5 deal: queue it as a fill, then send what is queued."""
        users = await asyncio.to_thread(self.client.linked_users)
        user = next((u for u in users if u.login == deal.login), None)
        if user is None:
            return
        spec = await asyncio.to_thread(self.client.symbol, deal.symbol)
        self.queue(user.account_id, to_fill(self.server, deal, spec, self.classes))
        await self.flush()

    def queue(self, account_id: str, fill: Fill) -> None:
        if all(f.externalId != fill.externalId for _, f in self.pending):
            self.pending.append((account_id, fill))

    async def flush(self) -> None:
        """Send queued fills in order; stop an account's at its first refusal."""
        async with self._lock:
            with tracer.start_as_current_span("flush fills", kind=trace.SpanKind.PRODUCER) as span:
                blocked: set[str] = set()
                kept: list[tuple[str, Fill]] = []
                sent = 0
                for account_id, fill in self.pending:
                    if account_id in blocked:
                        kept.append((account_id, fill))
                        continue
                    try:
                        outcome = await self.core.post_fill(account_id, fill)
                    except IngestRefused as err:
                        # Never accepted, never will be: drop it, keep the evidence.
                        span.record_exception(err)
                        log.error("fill %s dropped: %s", fill.externalId, err)
                        continue
                    if outcome is Outcome.accepted:
                        sent += 1
                        self.sent.add(fill.externalId)
                    elif outcome in (Outcome.frozen, Outcome.retry):
                        blocked.add(account_id)
                        kept.append((account_id, fill))
                self.pending = kept
                span.set_attributes(
                    {"app.ingest.fill_count": sent, "app.ingest.pending": len(kept)}
                )

    async def snapshots(self) -> None:
        """A snapshot of every linked user, after any queued fills."""
        await self.flush()
        with tracer.start_as_current_span("snapshots", kind=trace.SpanKind.PRODUCER) as span:
            users = await asyncio.to_thread(self.client.linked_users)
            sent = 0
            for user in users:
                if await self.snapshot(user) is Outcome.accepted:
                    sent += 1
            span.set_attributes({"app.snapshot.count": sent, "app.mt5.user_count": len(users)})

    async def snapshot(self, user: Mt5User) -> Outcome | None:
        """Post one user's snapshot. None when the core refused it."""
        positions = await asyncio.to_thread(self.client.positions, user.login)
        specs = [await asyncio.to_thread(self.client.symbol, p.symbol) for p in positions]
        snap = to_snapshot(
            self.server,
            user,
            list(zip(positions, specs, strict=True)),
            self.classes,
            self.currency,
            self.now(),
        )
        try:
            return await self.core.post_snapshot(user.account_id, snap)
        except IngestRefused as err:
            trace.get_current_span().record_exception(err)
            log.error("snapshot for %s refused: %s", user.account_id, err)
            return None

    async def run(self, interval_s: float) -> None:
        """Snapshot loop. A failed run is recorded on its span and the loop goes on."""
        while True:
            try:
                await self.snapshots()
            except Exception:  # the loop must outlive any one bad run
                log.exception("snapshot run failed")
            await asyncio.sleep(interval_s)
