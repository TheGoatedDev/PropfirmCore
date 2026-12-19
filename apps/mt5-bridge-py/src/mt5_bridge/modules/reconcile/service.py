"""Reconcile: catch up what the live feed missed (a dropped deal sink, a bridge
restart, a core outage). Per linked user it posts every deal the core has not
accepted from this bridge, compares the balance, then posts a fresh snapshot.
Each gap is a `reconcile.gap` span; the core dedupes fills by id, so
re-posting a fill it already has is harmless."""

import asyncio
import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal

from mt5_bridge.modules.ingest.core import CoreIngest
from mt5_bridge.modules.ingest.feed import Feed
from mt5_bridge.modules.ingest.mapping import to_fill
from mt5_bridge.modules.mt5.client import Mt5Client, Mt5User
from mt5_bridge.money import to_minor
from mt5_bridge.telemetry import tracer

log = logging.getLogger(__name__)

GapKind = Literal["missed_deal", "balance", "unknown_account"]


@dataclass(frozen=True)
class Gap:
    kind: GapKind
    account_id: str
    detail: str


class Reconcile:
    def __init__(
        self,
        client: Mt5Client,
        feed: Feed,
        core: CoreIngest,
        *,
        lookback: timedelta,
        overlap: timedelta = timedelta(minutes=1),
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self.client = client
        self.feed = feed
        self.core = core
        # The first run looks back this far; later runs start where the last one did.
        self.lookback = lookback
        self.overlap = overlap
        self.now = now
        self.since: datetime | None = None

    async def run_once(self) -> list[Gap]:
        start = self.now()
        since = start - self.lookback if self.since is None else self.since - self.overlap
        with tracer.start_as_current_span("reconcile") as span:
            users = await asyncio.to_thread(self.client.linked_users)
            gaps: list[Gap] = []
            for user in users:
                gaps += await self._user(user, since)
            self.since = start
            span.set_attributes(
                {
                    "app.mt5.user_count": len(users),
                    "app.reconcile.gap_count": len(gaps),
                    "app.reconcile.since": since.isoformat(),
                }
            )
        return gaps

    async def _user(self, user: Mt5User, since: datetime) -> list[Gap]:
        account = await self.core.account(user.account_id)
        if account is None:
            return [self._gap("unknown_account", user, f"login {user.login}")]
        gaps: list[Gap] = []
        for deal in await asyncio.to_thread(self.client.deals, user.login, since):
            spec = await asyncio.to_thread(self.client.symbol, deal.symbol)
            fill = to_fill(self.feed.server, deal, spec, self.feed.classes)
            if fill.externalId not in self.feed.sent:
                gaps.append(self._gap("missed_deal", user, fill.externalId))
                self.feed.queue(user.account_id, fill)
        await self.feed.flush()
        balance = to_minor(user.balance, self.feed.currency)
        if balance != account.balance:
            gaps.append(self._gap("balance", user, f"core {account.balance}, mt5 {balance}"))
        await self.feed.snapshot(user)
        return gaps

    def _gap(self, kind: GapKind, user: Mt5User, detail: str) -> Gap:
        with tracer.start_as_current_span("reconcile.gap") as span:
            span.set_attributes(
                {
                    "app.reconcile.gap_kind": kind,
                    "app.trading_account.id": user.account_id,
                    "app.mt5.login": user.login,
                    "app.reconcile.detail": detail,
                }
            )
        log.warning("reconcile gap %s for %s: %s", kind, user.account_id, detail)
        return Gap(kind, user.account_id, detail)

    async def run(self, interval_s: float) -> None:
        """Reconcile now, then every `interval_s`. A failed run is logged and the loop goes on."""
        while True:
            try:
                await self.run_once()
            except Exception:  # the loop must outlive any one bad run
                log.exception("reconcile run failed")
            await asyncio.sleep(interval_s)
