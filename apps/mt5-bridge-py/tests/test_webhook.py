from decimal import Decimal

import pytest
from conftest import GROUP, Send, provision
from fastapi.testclient import TestClient
from mt5_bridge.main import ConfigError, create_app, make_client
from mt5_bridge.modules.mt5.client import COMMENT_MAX, deal_comment
from mt5_bridge.modules.mt5.fake import FakeMt5
from mt5_bridge.settings import Settings


def money(account_id: str = "acc1", amount: int = 10_000) -> dict[str, object]:
    return {"accountId": account_id, "amount": amount, "currency": "USD"}


def test_unsigned_and_badly_signed_are_refused(send: Send, mt5: FakeMt5) -> None:
    assert send("account.frozen", {"accountId": "acc1"}, key=None).status_code == 401
    assert send("account.frozen", {"accountId": "acc1"}, key="wrong").status_code == 401
    assert mt5.users == {}


def test_previous_key_still_works_during_a_rotation(send: Send) -> None:
    provision(send)
    assert send("account.frozen", {"accountId": "acc1"}, key="old-key").status_code == 204


def test_invalid_event_is_400(send: Send) -> None:
    res = send("account.withdrawn", {"accountId": "acc1"})
    assert res.status_code == 400
    assert res.json()["code"] == "invalid_event"


def test_provision_creates_one_user_with_its_starting_balance(send: Send, mt5: FakeMt5) -> None:
    out = provision(send)
    login = int(out.login)
    user = mt5.find_user("acc1")
    assert user is not None
    assert user.login == login
    assert user.group == GROUP
    assert user.balance == Decimal("50000.00")
    assert mt5.password_of(login) == out.password


def test_a_provision_retry_keeps_the_user_and_gives_a_working_password(
    send: Send, mt5: FakeMt5
) -> None:
    first = provision(send)
    again = provision(send)
    assert again.login == first.login
    assert again.password != first.password
    assert mt5.password_of(int(again.login)) == again.password
    assert len(mt5.users) == 1
    user = mt5.find_user("acc1")
    assert user is not None
    assert user.balance == Decimal("50000.00")


def test_provision_in_another_currency_is_422(send: Send, mt5: FakeMt5) -> None:
    res = send("account.provisioned", {"accountId": "acc1", "balance": 100, "currency": "EUR"})
    assert res.status_code == 422
    assert mt5.users == {}


def test_withdraw_applies_once_per_message_id(send: Send, mt5: FakeMt5) -> None:
    provision(send)
    assert send("account.withdrawn", money(), msg_id="msg_w1").status_code == 204
    assert send("account.withdrawn", money(), msg_id="msg_w1").status_code == 204
    user = mt5.find_user("acc1")
    assert user is not None
    assert user.balance == Decimal("49900.00")
    assert send("account.deposited", money(), msg_id="msg_d1").status_code == 204
    user = mt5.find_user("acc1")
    assert user is not None
    assert user.balance == Decimal("50000.00")


def test_a_lost_answer_then_a_retry_moves_the_balance_once(send: Send, mt5: FakeMt5) -> None:
    provision(send)
    mt5.fail_next("balance_answer")
    assert send("account.withdrawn", money(), msg_id="msg_w1").status_code == 502
    assert send("account.withdrawn", money(), msg_id="msg_w1").status_code == 204
    user = mt5.find_user("acc1")
    assert user is not None
    assert user.balance == Decimal("49900.00")


def test_unknown_account_is_404(send: Send) -> None:
    res = send("account.withdrawn", money("nobody"))
    assert res.status_code == 404
    assert res.json()["code"] == "unknown_account"


def test_freeze_and_unfreeze_toggle_trading(send: Send, mt5: FakeMt5) -> None:
    login = int(provision(send).login)
    assert send("account.frozen", {"accountId": "acc1"}).status_code == 204
    assert mt5.users[login].trade_disabled
    assert send("account.unfrozen", {"accountId": "acc1"}).status_code == 204
    assert not mt5.users[login].trade_disabled


def test_close_is_idempotent(send: Send, mt5: FakeMt5) -> None:
    login = int(provision(send).login)
    pos = mt5.open_position(login, "EURUSD", "buy", 2)
    data = {"accountId": "acc1", "positionId": str(pos.ticket)}
    assert send("position.closed", data, msg_id="msg_c1").status_code == 204
    assert mt5.positions(login) == []
    assert send("position.closed", data, msg_id="msg_c2").status_code == 204


def test_an_mt5_failure_is_502_so_the_core_retries(send: Send, mt5: FakeMt5) -> None:
    provision(send)
    mt5.fail_next("set_trade_disabled")
    res = send("account.frozen", {"accountId": "acc1"})
    assert res.status_code == 502
    assert res.json()["code"] == "mt5_failed"


def test_startup_refuses_a_group_in_another_currency(settings: Settings) -> None:
    with pytest.raises(ConfigError, match="EUR"):
        create_app(settings, FakeMt5(currency="EUR", groups=(GROUP,)))


def test_long_keys_are_hashed_into_the_comment_limit() -> None:
    assert deal_comment("msg_short") == "msg_short"
    long = deal_comment("msg_" + "x" * 40)
    assert len(long) == COMMENT_MAX
    assert long.startswith("h:")
    assert long == deal_comment("msg_" + "x" * 40)


def test_dev_drop_sinks_stops_the_live_feed(client: TestClient, mt5: FakeMt5) -> None:
    seen: list[object] = []
    mt5.subscribe_deals(seen.append)
    assert client.post("/dev/sinks/drop").status_code == 204
    login = mt5.add_user("acc1", GROUP, 100, "pw")
    mt5.open_position(login, "EURUSD", "buy", 1)
    assert seen == []


def test_a_fake_group_in_another_currency_stops_startup(settings: Settings) -> None:
    bad = settings.model_copy(update={"fake_mt5_currency": "EUR"})
    with pytest.raises(ConfigError, match="uses EUR"):
        create_app(bad, make_client(bad))
