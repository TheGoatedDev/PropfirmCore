"""Replays every Quint ITF trace of packages/specs/bridge.qnt against the bridge
on FakeMt5. The test plays the core (messages, attempts, lost answers, the close
outbox) and the trader; the bridge and FakeMt5 play the system.

Turbo runs `^traces` first, so the trace files exist and match the current spec.
"""

import json
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from conftest import GROUP, KEY, signed_post
from contracts.models import BridgeProvisioned
from fastapi.testclient import TestClient
from mt5_bridge.main import create_app
from mt5_bridge.modules.mt5.fake import FakeMt5
from mt5_bridge.settings import Settings
from pydantic import SecretStr

# Paths are relative to the package root (pytest runs there).
TRACES = sorted((Path.cwd() / "../../packages/specs/traces").glob("bridge_*.itf.json"))

# Same ids as KIND in bridge.qnt.
KIND = {1: "provision", 2: "withdraw", 3: "deposit", 4: "freeze", 5: "unfreeze"}
START_BALANCE = 100
AMOUNT = 10
ACCOUNT = "acc-replay"


def to_int(v: dict[str, str]) -> int:
    return int(v["#bigint"])


def to_ints(v: dict[str, list[Any]]) -> set[int]:
    return {to_int(x) for x in v["#set"]}


def to_map(v: dict[str, list[Any]]) -> dict[int, int]:
    return {to_int(k): to_int(n) for k, n in v["#map"]}


def strip(state: dict[str, Any]) -> dict[str, Any]:
    """Drop the module path prefix (`fixed::bridge::mt5Balance` -> `mt5Balance`)."""
    return {k.split("::")[-1]: v for k, v in state.items()}


def settings() -> Settings:
    return Settings(
        core_url="http://core.test",
        ingest_key=SecretStr("k"),
        bridge_key=SecretStr(KEY),
        firm_currency="USD",
        mt5_client="fake",
        mt5_group=GROUP,
        _env_file=None,
    )


def event(m: int) -> tuple[str, dict[str, Any]]:
    kind = KIND[m]
    if kind == "provision":
        return "account.provisioned", {
            "accountId": ACCOUNT,
            "balance": START_BALANCE * 100,
            "currency": "USD",
        }
    if kind in ("withdraw", "deposit"):
        type_ = "account.withdrawn" if kind == "withdraw" else "account.deposited"
        return type_, {"accountId": ACCOUNT, "amount": AMOUNT * 100, "currency": "USD"}
    type_ = "account.frozen" if kind == "freeze" else "account.unfrozen"
    return type_, {"accountId": ACCOUNT}


def test_traces_exist() -> None:
    assert TRACES


@pytest.mark.parametrize("trace", TRACES, ids=lambda p: p.name)
def test_conforms(trace: Path) -> None:
    states = json.loads(trace.read_text())["states"]
    mt5 = FakeMt5(currency="USD", groups=(GROUP,))
    client = TestClient(create_app(settings(), mt5))
    current = 0
    core_password: str | None = None
    tickets: dict[int, int] = {}  # spec position id -> MT5 ticket
    close_sends = 0

    def login() -> int:
        user = mt5.find_user(ACCOUNT)
        assert user is not None
        return user.login

    for raw in states[1:]:
        s = strip(raw)
        action = s["actionTaken"]
        picks = {k: v["value"] for k, v in s["nondetPicks"].items() if v["tag"] == "Some"}
        match action:
            case "coreSends" | "coreResends":
                current = to_int(picks["m"])
            case "attempt":
                if picks["reached"]:
                    type_, data = event(current)
                    # Ids are stable per operation, as the core sends them.
                    res = signed_post(client, type_, data, f"msg_op-{current}")
                    assert res.is_success, res.text
                    if not picks["lost"] and KIND[current] == "provision":
                        core_password = BridgeProvisioned.model_validate(res.json()).password
                if to_int(s["current"]) == 0:
                    current = 0
            case "traderOpens":
                p = to_int(picks["p"])
                tickets[p] = mt5.open_position(login(), "EURUSD", "buy", 0.5).ticket
            case "traderCloses":
                assert mt5.close_position(login(), tickets[to_int(picks["p"])])
            case "breach":
                pass  # the core puts the close in its outbox; nothing reaches the bridge
            case "sendClose":
                if picks["reached"]:
                    close_sends += 1
                    data = {"accountId": ACCOUNT, "positionId": str(tickets[to_int(picks["p"])])}
                    res = signed_post(client, "position.closed", data, f"msg_close-{close_sends}")
                    assert res.is_success, res.text
            case "bridgeRestarts":
                mt5.unsubscribe_all()
                client = TestClient(create_app(settings(), mt5))
            case _:
                pytest.fail(f"unknown action {action}")

        at = f"state {raw['#meta']['index']} after {action}"
        users = mt5.linked_users()
        assert len(users) == to_int(s["mt5Users"]), at
        if users:
            user = users[0]
            assert user.balance == Decimal(to_int(s["mt5Balance"])), at
            assert user.trade_disabled == s["mt5TradeDisabled"], at
            comments = mt5.users[user.login].balance_comments
            applied = to_map(s["applied"])
            for money in (2, 3):
                assert comments.count(f"msg_op-{money}") == applied[money], at
            if s["coreProvisioned"]:
                assert mt5.password_of(user.login) == core_password, at
            open_ids = {
                p for p, t in tickets.items() if t in {x.ticket for x in mt5.positions(user.login)}
            }
            assert open_ids == to_ints(s["mt5Open"]), at
