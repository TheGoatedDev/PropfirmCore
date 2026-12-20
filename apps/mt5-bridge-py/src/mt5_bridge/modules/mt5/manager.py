"""`Mt5Client` on a real MT5 server, through MetaQuotes' Manager API
(`MT5Manager`, Windows only).

Names and signatures come from the type stub in mt5manager 5.0.6231. What the
stub cannot show is marked `unverified`: units, argument types and what a
call does on a live server. Check those against a real server before going
live.

The trading account id is stamped on the MT5 user's `Account` field (the
id of the client's account in an external system).
"""

# MT5Manager objects are untyped native ones: Any is their real type here.
# ruff: noqa: ANN401

import importlib
import secrets
from collections.abc import Callable
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, Literal

from .client import Mt5Client, Mt5Deal, Mt5Error, Mt5Position, Mt5Symbol, Mt5User

# unverified: MTDeal/MTPosition Volume is in 1/10000 lots, as in the C++ API.
VOLUME_PER_LOT = 10_000
# Deals since this time count as the whole history.
EPOCH = datetime(2000, 1, 1, tzinfo=UTC)
TIMEOUT_MS = 30_000


class ManagerApiClient:
    def __init__(
        self,
        *,
        server: str,
        login: int,
        password: str,
        group: str,
        mt5: Any = None,
    ) -> None:
        # `mt5` is the MT5Manager module; tests pass a stand-in.
        self.mt5: Any = mt5 if mt5 is not None else importlib.import_module("MT5Manager")
        self.group = group
        self.api: Any = self.mt5.ManagerAPI()
        ok = self.api.Connect(
            server,
            login,
            password,
            self.mt5.ManagerAPI.EnPumpModes.PUMP_MODE_FULL,
            TIMEOUT_MS,
        )
        self._check(ok, "connect")
        self._sinks: list[Any] = []

    def _check(self, ok: object, what: str) -> None:
        if not ok:
            raise Mt5Error(f"MT5 {what} failed: {self.mt5.LastError()}")

    def _user(self, raw: Any) -> Mt5User:
        account: Any = self.api.UserAccountGet(raw.Login)
        disabled = self.mt5.MTUser.EnUsersRights.USER_RIGHT_TRADE_DISABLED
        return Mt5User(
            login=int(raw.Login),
            account_id=str(raw.Account),
            group=str(raw.Group),
            trade_disabled=bool(raw.Rights & disabled),
            balance=Decimal(str(raw.Balance)),
            equity=Decimal(str(account.Equity if account else raw.Balance)),
        )

    def group_currency(self, group: str) -> str:
        con: Any = self.api.GroupGet(group)
        self._check(con, f"group {group}")
        return str(con.Currency)

    def find_user(self, account_id: str) -> Mt5User | None:
        return next((u for u in self.linked_users() if u.account_id == account_id), None)

    def linked_users(self) -> list[Mt5User]:
        users: Any = self.api.UserGetByGroup(self.group)
        if users is None or users is False:
            self._check(False, f"users of {self.group}")
        return [self._user(u) for u in users if str(u.Account)]

    def add_user(self, account_id: str, group: str, leverage: int, password: str) -> int:
        user: Any = self.mt5.MTUser(self.api)  # unverified: the constructor's argument
        user.Group = group
        user.Leverage = leverage
        user.Account = account_id
        user.Name = account_id
        user.Rights = self.mt5.MTUser.EnUsersRights.USER_RIGHT_DEFAULT
        # The investor password is never handed out.
        self._check(self.api.UserAdd(user, password, secrets.token_urlsafe(12)), "user add")
        return int(user.Login)

    def set_password(self, login: int, password: str) -> None:
        main = self.mt5.MTUser.EnUsersPasswords.USER_PASS_MAIN
        self._check(self.api.UserPasswordChange(main, login, password), "password change")

    def _balance_deals(self, login: int) -> list[Any]:
        # unverified: DealRequest takes datetimes for from/to.
        deals: Any = self.api.DealRequest(login, EPOCH, datetime.now(UTC))
        if deals is None or deals is False:
            self._check(False, f"deals of {login}")
        balance = self.mt5.MTDeal.EnDealAction.DEAL_BALANCE
        return [d for d in deals if d.Action == balance]

    def has_balance_deal(self, login: int, comment: str) -> bool:
        return any(str(d.Comment) == comment for d in self._balance_deals(login))

    def balance(self, login: int, amount: Decimal, comment: str) -> None:
        balance = self.mt5.MTDeal.EnDealAction.DEAL_BALANCE
        # unverified: value is in major units of the group currency.
        ok = self.api.DealerBalance(login, float(amount), balance, comment)
        self._check(ok, "balance")

    def set_trade_disabled(self, login: int, disabled: bool) -> None:
        user: Any = self.api.UserRequest(login)
        self._check(user, f"user {login}")
        flag = self.mt5.MTUser.EnUsersRights.USER_RIGHT_TRADE_DISABLED
        user.Rights = (user.Rights | flag) if disabled else (user.Rights & ~flag)
        self._check(self.api.UserUpdate(user), "user update")

    def _side(self, action: Any, buy: Any) -> Literal["buy", "sell"]:
        return "buy" if action == buy else "sell"

    def positions(self, login: int) -> list[Mt5Position]:
        raw: Any = self.api.PositionGet(login)
        buy = self.mt5.MTPosition.EnPositionAction.POSITION_BUY
        return [
            Mt5Position(
                ticket=int(p.Position),
                login=int(p.Login),
                symbol=str(p.Symbol),
                side=self._side(p.Action, buy),
                volume=p.Volume / VOLUME_PER_LOT,
                price_open=float(p.PriceOpen),
                opened_at=datetime.fromtimestamp(p.TimeCreate, UTC),
            )
            for p in raw or []
        ]

    def close_position(self, login: int, ticket: int) -> bool:
        pos = next((p for p in self.positions(login) if p.ticket == ticket), None)
        if pos is None:
            return False
        # unverified: a dealer request that executes against the position at market.
        req: Any = self.mt5.MTRequest(self.api)
        req.Action = self.mt5.MTRequest.EnTradeActions.TA_DEALER_POS_EXECUTE
        req.Login = login
        req.Symbol = pos.symbol
        req.Position = ticket
        req.Volume = round(pos.volume * VOLUME_PER_LOT)
        order = self.mt5.MTOrder.EnOrderType
        req.Type = order.OP_SELL if pos.side == "buy" else order.OP_BUY
        self._check(self.api.DealerSend(req, None), "close")
        return True

    def _deal(self, d: Any) -> Mt5Deal | None:
        action = self.mt5.MTDeal.EnDealAction
        if d.Action not in (action.DEAL_BUY, action.DEAL_SELL):
            return None
        return Mt5Deal(
            ticket=int(d.Deal),
            login=int(d.Login),
            position_id=int(d.PositionID),
            symbol=str(d.Symbol),
            side=self._side(d.Action, action.DEAL_BUY),
            volume=d.Volume / VOLUME_PER_LOT,
            price=float(d.Price),
            time=datetime.fromtimestamp(d.TimeMsc / 1000, UTC),
        )

    def deals(self, login: int, since: datetime) -> list[Mt5Deal]:
        raw: Any = self.api.DealRequest(login, since, datetime.now(UTC))
        if raw is None or raw is False:
            self._check(False, f"deals of {login}")
        found = [d for d in map(self._deal, raw) if d is not None and d.time >= since]
        return sorted(found, key=lambda d: d.time)

    def symbol(self, name: str) -> Mt5Symbol:
        con: Any = self.api.SymbolGet(name)
        self._check(con, f"symbol {name}")
        return Mt5Symbol(
            name=str(con.Symbol),
            path=str(con.Path),
            contract_size=float(con.ContractSize),
            tick_size=float(con.TickSize or con.Point),
            currency_profit=str(con.CurrencyProfit),
        )

    def subscribe_deals(self, on_deal: Callable[[Mt5Deal], None]) -> None:
        client = self

        # unverified: the API calls OnDealAdd on any object passed to DealSubscribe.
        class Sink:
            def OnDealAdd(self, raw: Any) -> None:
                deal = client._deal(raw)
                if deal is not None:
                    on_deal(deal)

        sink = Sink()
        self._check(self.api.DealSubscribe(sink), "deal subscribe")
        self._sinks.append(sink)  # the API holds no reference of its own


def _conforms(client: ManagerApiClient) -> Mt5Client:
    """Type-checked: ManagerApiClient has every Mt5Client method."""
    return client
