import json
from datetime import timedelta
from decimal import Decimal
from typing import Any

import httpx
import pytest
from conftest import GROUP
from mt5_bridge.modules.ingest.core import CoreIngest
from mt5_bridge.modules.ingest.feed import Feed
from mt5_bridge.modules.ingest.mapping import SymbolClasses
from mt5_bridge.modules.mt5.fake import FakeMt5
from mt5_bridge.modules.reconcile.service import Reconcile
from test_feed import NOW


def account_wire(account_id: str, balance: int) -> dict[str, Any]:
    return {
        "id": account_id,
        "userId": "u1",
        "productId": "p1",
        "phaseIndex": 0,
        "status": "active",
        "startBalance": 5_000_000,
        "equity": balance,
        "balance": balance,
        "peakEquity": balance,
        "dailyStartEquity": balance,
        "tradingDayKey": None,
        "tradingDays": [],
        "dailyPnls": [],
        "ruleset": {
            "profitTarget": 0.1,
            "maxDrawdown": 0.1,
            "dailyDrawdown": 0.05,
            "minTradingDays": 0,
        },
        "brokerId": "b1",
        "brokerLogin": "1",
        "brokerPassword": "pw",
        "currency": "USD",
    }


class Core:
    """The core's Ingest: knows `balances` (minor units) per account, records posts."""

    def __init__(self) -> None:
        self.balances: dict[str, int] = {}
        self.posts: list[tuple[str, dict[str, Any]]] = []

    def handler(self, req: httpx.Request) -> httpx.Response:
        parts = req.url.path.split("/")
        if req.method == "GET":
            account_id = parts[-1]
            if account_id not in self.balances:
                return httpx.Response(404, json={})
            return httpx.Response(200, json=account_wire(account_id, self.balances[account_id]))
        self.posts.append((parts[-1], json.loads(req.content)))
        return httpx.Response(202, json={})

    def fill_ids(self) -> list[str]:
        return [f["externalId"] for kind, b in self.posts if kind == "fills" for f in b["fills"]]


@pytest.fixture
def core() -> Core:
    return Core()


@pytest.fixture
def parts(core: Core, mt5: FakeMt5) -> tuple[Feed, Reconcile]:
    http = httpx.AsyncClient(
        transport=httpx.MockTransport(core.handler), base_url="http://core.test/v1/ingest/"
    )
    mt5.now = lambda: NOW
    ingest = CoreIngest(http)
    feed = Feed(mt5, ingest, server="s1", currency="USD", classes=SymbolClasses(), now=lambda: NOW)
    rec = Reconcile(mt5, feed, ingest, lookback=timedelta(hours=1), now=lambda: NOW)
    return feed, rec


def linked(mt5: FakeMt5, core: Core, account_id: str = "acc1") -> int:
    login = mt5.add_user(account_id, GROUP, 100, "pw")
    mt5.balance(login, Decimal(50_000), "init")
    core.balances[account_id] = 5_000_000
    return login


async def test_a_deal_the_feed_missed_is_backfilled_once(
    parts: tuple[Feed, Reconcile], core: Core, mt5: FakeMt5
) -> None:
    feed, rec = parts
    login = linked(mt5, core)
    mt5.open_position(login, "EURUSD", "buy", 1)
    await feed.deal(mt5.history[-1])  # seen live
    mt5.open_position(login, "EURUSD", "sell", 1)  # the sink dropped this one
    missed = f"mt5:s1:deal:{mt5.history[-1].ticket}"

    gaps = await rec.run_once()
    assert [(g.kind, g.detail) for g in gaps] == [("missed_deal", missed)]
    assert core.fill_ids().count(missed) == 1
    assert core.posts[-1][0] == "snapshots"

    assert await rec.run_once() == []  # sent now: no gap the second time
    assert core.fill_ids().count(missed) == 1


async def test_a_drifted_balance_is_a_gap_and_gets_a_fresh_snapshot(
    parts: tuple[Feed, Reconcile], core: Core, mt5: FakeMt5
) -> None:
    _, rec = parts
    login = linked(mt5, core)
    mt5.balance(login, Decimal(-1_000), "withdraw outside the core")
    gaps = await rec.run_once()
    assert [(g.kind, g.detail) for g in gaps] == [("balance", "core 5000000, mt5 4900000")]
    kind, snap = core.posts[-1]
    assert (kind, snap["balance"]) == ("snapshots", 4_900_000)


async def test_an_mt5_user_the_core_does_not_know_is_a_gap(
    parts: tuple[Feed, Reconcile], core: Core, mt5: FakeMt5
) -> None:
    _, rec = parts
    mt5.add_user("ghost", GROUP, 100, "pw")
    gaps = await rec.run_once()
    assert [g.kind for g in gaps] == ["unknown_account"]
    assert core.posts == []


async def test_later_runs_start_where_the_last_one_did(
    parts: tuple[Feed, Reconcile], core: Core, mt5: FakeMt5
) -> None:
    _, rec = parts
    linked(mt5, core)
    times = iter([NOW, NOW + timedelta(minutes=5)])
    rec.now = lambda: next(times)
    seen: list[Any] = []
    real = mt5.deals
    mt5.deals = lambda login, since: seen.append(since) or real(login, since)  # type: ignore[method-assign]
    await rec.run_once()
    await rec.run_once()
    assert seen == [NOW - timedelta(hours=1), NOW - timedelta(minutes=1)]
