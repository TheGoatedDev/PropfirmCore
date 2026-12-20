import json
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

import httpx
import pytest
from conftest import GROUP
from mt5_bridge.modules.ingest.core import CoreIngest
from mt5_bridge.modules.ingest.feed import Feed
from mt5_bridge.modules.ingest.mapping import SymbolClasses, to_fill
from mt5_bridge.modules.mt5.fake import SYMBOLS, FakeMt5

NOW = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)


class Core:
    """The core's Ingest: answers with `status_for(path)`, records every call."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, dict[str, str], dict[str, Any]]] = []
        self.status: dict[str, int] = {}

    def handler(self, req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content) if req.content else {}
        self.calls.append((req.url.path, dict(req.headers), body))
        kind = req.url.path.rsplit("/", 1)[-1]
        return httpx.Response(self.status.get(kind, 202), json={})

    def paths(self) -> list[str]:
        return [p for p, _, _ in self.calls]


@pytest.fixture
def core() -> Core:
    return Core()


@pytest.fixture
def feed(core: Core, mt5: FakeMt5) -> Feed:
    http = httpx.AsyncClient(
        transport=httpx.MockTransport(core.handler),
        base_url="http://core.test/v1/ingest/",
        headers={"authorization": "Bearer ik"},
    )
    mt5.now = lambda: NOW
    return Feed(
        mt5,
        CoreIngest(http),
        server="s1",
        currency="USD",
        classes=SymbolClasses.parse("Crypto\\=crypto,Indices\\=futures"),
        now=lambda: NOW,
    )


def linked(mt5: FakeMt5, account_id: str = "acc1") -> int:
    login = mt5.add_user(account_id, GROUP, 100, "pw")
    mt5.balance(login, Decimal(50_000), "init")
    return login


def test_symbol_classes_match_the_longest_prefix() -> None:
    classes = SymbolClasses.parse("Crypto\\=crypto, Crypto\\Alt\\=equity")
    assert classes.of(SYMBOLS["BTCUSD"]) == "crypto"
    assert classes.of(SYMBOLS["EURUSD"]) == "fx"
    with pytest.raises(ValueError, match="prefix=class"):
        SymbolClasses.parse("crypto")


def test_a_deal_is_a_fill_in_lots_with_the_contract_size(mt5: FakeMt5) -> None:
    login = linked(mt5)
    mt5.now = lambda: NOW
    mt5.open_position(login, "EURUSD", "sell", 1.5)
    deal = mt5.history[-1]
    fill = to_fill("s1", deal, SYMBOLS["EURUSD"], SymbolClasses())
    wire = fill.model_dump(mode="json", by_alias=True)
    assert wire["externalId"] == f"mt5:s1:deal:{deal.ticket}"
    assert wire["positionId"] == str(deal.position_id)
    assert (wire["qty"], wire["multiplier"], wire["tickSize"]) == (1.5, 100_000, 0.00001)
    assert (wire["class"], wire["side"], wire["currency"]) == ("fx", "sell", "USD")
    assert wire["ts"] == "2026-12-19T12:00:00Z"


async def test_each_deal_goes_to_ingest_once_with_its_id_as_idempotency_key(
    feed: Feed, core: Core, mt5: FakeMt5
) -> None:
    login = linked(mt5)
    mt5.open_position(login, "BTCUSD", "buy", 2)
    await feed.deal(mt5.history[-1])
    await feed.deal(mt5.history[-1])
    (path, headers, body), *_ = core.calls
    assert path == "/v1/ingest/trading-accounts/acc1/fills"
    assert headers["authorization"] == "Bearer ik"
    assert headers["idempotency-key"] == body["fills"][0]["externalId"]
    assert body["fills"][0]["class"] == "crypto"
    assert len(core.calls) == 2  # the duplicate is sent again; the core dedupes by id
    assert feed.pending == []


async def test_a_frozen_account_keeps_its_fills_until_the_core_takes_them(
    feed: Feed, core: Core, mt5: FakeMt5
) -> None:
    login = linked(mt5)
    core.status["fills"] = 409
    mt5.open_position(login, "EURUSD", "buy", 1)
    await feed.deal(mt5.history[-1])
    assert len(feed.pending) == 1
    core.status["fills"] = 202
    await feed.snapshots()
    assert feed.pending == []
    assert core.paths()[-2:] == [
        "/v1/ingest/trading-accounts/acc1/fills",
        "/v1/ingest/trading-accounts/acc1/snapshots",
    ]


async def test_an_unknown_account_or_a_refused_fill_is_dropped(
    feed: Feed, core: Core, mt5: FakeMt5
) -> None:
    login = linked(mt5)
    for status in (404, 422):
        core.status["fills"] = status
        mt5.open_position(login, "EURUSD", "buy", 1)
        await feed.deal(mt5.history[-1])
        assert feed.pending == []


async def test_snapshots_carry_every_linked_user_in_minor_units(
    feed: Feed, core: Core, mt5: FakeMt5
) -> None:
    login = linked(mt5)
    linked(mt5, "acc2")
    mt5.open_position(login, "EURUSD", "sell", 0.5)
    mt5.set_price("EURUSD", 1.09)  # the sell is 0.01 * 0.5 * 100k = 500 up
    core.calls.clear()
    await feed.snapshots()
    snaps = {p: b for p, _, b in core.calls}
    one = snaps["/v1/ingest/trading-accounts/acc1/snapshots"]
    assert (one["balance"], one["equity"], one["currency"]) == (5_000_000, 5_050_000, "USD")
    assert one["positions"][0]["qty"] == -0.5
    assert one["externalId"].startswith(f"mt5:s1:snap:{login}:")
    assert snaps["/v1/ingest/trading-accounts/acc2/snapshots"]["positions"] == []


async def test_ingest_bodies_match_the_core_schema(feed: Feed, core: Core, mt5: FakeMt5) -> None:
    # zod: realizedPnl is optional (absent, never null); closedAt is required and nullable.
    login = linked(mt5)
    mt5.open_position(login, "EURUSD", "buy", 1)
    await feed.deal(mt5.history[-1])
    await feed.snapshots()
    fills = [b for p, _, b in core.calls if p.endswith("/fills")]
    snap = next(b for p, _, b in core.calls if p.endswith("/snapshots"))
    assert all(None not in f.values() for b in fills for f in b["fills"])
    (position,) = snap["positions"]
    assert "realizedPnl" not in position
    assert position["closedAt"] is None
