"""ManagerApiClient on a stand-in MT5Manager module, and, on Windows, a check
that every name it uses exists in the real one."""

import enum
import sys
from datetime import UTC, datetime
from decimal import Decimal
from types import SimpleNamespace
from typing import Any

import pytest
from mt5_bridge.modules.mt5.client import Mt5Error
from mt5_bridge.modules.mt5.manager import ManagerApiClient

NAMES = {
    "ManagerAPI": [
        "Connect",
        "GroupGet",
        "UserGetByGroup",
        "UserAccountGet",
        "UserAdd",
        "UserPasswordChange",
        "DealRequest",
        "DealerBalance",
        "UserRequest",
        "UserUpdate",
        "PositionGet",
        "DealerSend",
        "SymbolGet",
        "DealSubscribe",
    ],
    "ManagerAPI.EnPumpModes": ["PUMP_MODE_FULL"],
    "MTUser.EnUsersRights": ["USER_RIGHT_TRADE_DISABLED", "USER_RIGHT_DEFAULT"],
    "MTUser.EnUsersPasswords": ["USER_PASS_MAIN"],
    "MTDeal.EnDealAction": ["DEAL_BALANCE", "DEAL_BUY", "DEAL_SELL"],
    "MTPosition.EnPositionAction": ["POSITION_BUY"],
    "MTRequest.EnTradeActions": ["TA_DEALER_POS_EXECUTE"],
    "MTOrder.EnOrderType": ["OP_BUY", "OP_SELL"],
    "": ["LastError", "MTUser", "MTRequest"],
}


@pytest.mark.skipif(sys.platform != "win32", reason="MT5Manager is Windows only")
def test_every_name_the_client_uses_exists_in_mt5manager() -> None:
    import MT5Manager  # ty: ignore[import-not-found]

    for path, names in NAMES.items():
        obj: Any = MT5Manager
        for part in filter(None, path.split(".")):
            obj = getattr(obj, part)
        missing = [n for n in names if not hasattr(obj, n)]
        assert missing == [], f"{path or 'MT5Manager'} lacks {missing}"


class Rights(enum.IntFlag):
    USER_RIGHT_DEFAULT = 1
    USER_RIGHT_TRADE_DISABLED = 4


class Action(enum.IntEnum):
    DEAL_BUY = 0
    DEAL_SELL = 1
    DEAL_BALANCE = 2


class Api:
    """The stand-in server: one group, users by login, deals."""

    def __init__(self) -> None:
        self.users: dict[int, SimpleNamespace] = {}
        self.deals: list[SimpleNamespace] = []
        self.next_login = 1000
        self.connected = True

    def Connect(self, *_: object) -> bool:
        return self.connected

    def GroupGet(self, name: str) -> object:
        return SimpleNamespace(Currency="USD") if name == "demo\\prop" else None

    def UserGetByGroup(self, _: str) -> list[SimpleNamespace]:
        return list(self.users.values())

    def UserAccountGet(self, login: int) -> object:
        return SimpleNamespace(Equity=self.users[login].Balance + 5)

    def UserAdd(self, user: SimpleNamespace, _master: str, _investor: str) -> bool:
        user.Login = self.next_login
        user.Balance = 0.0
        self.users[user.Login] = user
        self.next_login += 1
        return True

    def UserRequest(self, login: int) -> object:
        return SimpleNamespace(**vars(self.users[login]))

    def UserUpdate(self, user: SimpleNamespace) -> bool:
        self.users[user.Login] = user
        return True

    def DealRequest(self, login: int, _from: datetime, _to: datetime) -> list[object]:
        return [d for d in self.deals if d.Login == login]

    def DealerBalance(self, login: int, value: float, kind: int, comment: str) -> bool:
        self.users[login].Balance += value
        self.deals.append(SimpleNamespace(Login=login, Action=kind, Comment=comment))
        return True


class MtUser:
    EnUsersRights = Rights
    EnUsersPasswords = SimpleNamespace(USER_PASS_MAIN=0)

    def __call__(self, _: object) -> SimpleNamespace:
        return SimpleNamespace(Account="", Rights=0)


class ManagerApi:
    EnPumpModes = SimpleNamespace(PUMP_MODE_FULL=0)

    def __init__(self, api: Api) -> None:
        self.api = api

    def __call__(self) -> Api:
        return self.api


def stand_in(api: Api) -> Any:
    """The MT5Manager module, as far as the tests reach."""
    return SimpleNamespace(
        ManagerAPI=ManagerApi(api),
        MTUser=MtUser(),
        MTDeal=SimpleNamespace(EnDealAction=Action),
        LastError=lambda: (1, "MT_RET_ERROR", "no"),
    )


def client(api: Api) -> ManagerApiClient:
    return ManagerApiClient(
        server="s",
        login=1,
        password="p",  # noqa: S106
        group="demo\\prop",
        mt5=stand_in(api),
    )


def test_a_new_user_carries_the_account_id_and_is_found_by_it() -> None:
    api = Api()
    c = client(api)
    login = c.add_user("acc1", "demo\\prop", 100, "pw")
    found = c.find_user("acc1")
    assert found is not None
    assert (found.login, found.group, found.trade_disabled) == (login, "demo\\prop", False)
    assert c.find_user("acc2") is None
    assert c.group_currency("demo\\prop") == "USD"


def test_balance_deals_are_found_by_comment() -> None:
    api = Api()
    c = client(api)
    login = c.add_user("acc1", "demo\\prop", 100, "pw")
    c.balance(login, Decimal("50000.00"), "init:acc1")
    assert c.has_balance_deal(login, "init:acc1")
    assert not c.has_balance_deal(login, "msg_other")
    user = c.find_user("acc1")
    assert user is not None
    assert (user.balance, user.equity) == (Decimal("50000.0"), Decimal("50005.0"))


def test_freeze_sets_and_clears_only_the_trade_disabled_right() -> None:
    api = Api()
    c = client(api)
    login = c.add_user("acc1", "demo\\prop", 100, "pw")
    c.set_trade_disabled(login, True)
    assert api.users[login].Rights == Rights.USER_RIGHT_DEFAULT | Rights.USER_RIGHT_TRADE_DISABLED
    c.set_trade_disabled(login, False)
    assert api.users[login].Rights == Rights.USER_RIGHT_DEFAULT


def test_a_failed_call_raises_with_the_api_error() -> None:
    api = Api()
    api.connected = False
    with pytest.raises(Mt5Error, match="connect failed"):
        client(api)
    with pytest.raises(Mt5Error, match="group nope"):
        client(Api()).group_currency("nope")


def test_trade_deals_map_volume_to_lots() -> None:
    api = Api()
    c = client(api)
    api.deals.append(
        SimpleNamespace(
            Login=7,
            Action=Action.DEAL_SELL,
            Deal=11,
            PositionID=3,
            Symbol="EURUSD",
            Volume=15_000,
            Price=1.1,
            TimeMsc=1_766_145_600_000,
            Comment="",
        )
    )
    api.deals.append(SimpleNamespace(Login=7, Action=Action.DEAL_BALANCE, Comment="x"))
    (deal,) = c.deals(7, datetime(2025, 1, 1, tzinfo=UTC))
    assert (deal.ticket, deal.side, deal.volume, deal.position_id) == (11, "sell", 1.5, 3)
