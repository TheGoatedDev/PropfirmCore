"""An in-memory MT5 server for tests and local runs. Not a model of every MT5
rule: users, balance deals, trade rights, positions, deals and prices."""

import itertools
import threading
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from decimal import Decimal
from typing import Literal

from .client import Mt5Deal, Mt5Error, Mt5Position, Mt5Symbol, Mt5User

SYMBOLS = {
    s.name: s
    for s in [
        Mt5Symbol("EURUSD", "Forex\\Majors\\EURUSD", 100_000, 0.00001, "USD"),
        Mt5Symbol("BTCUSD", "Crypto\\BTCUSD", 1, 0.01, "USD"),
        Mt5Symbol("US500", "Indices\\US500", 1, 0.01, "USD"),
    ]
}
DEFAULT_PRICES = {"EURUSD": 1.1, "BTCUSD": 60_000.0, "US500": 5_000.0}


@dataclass
class _User:
    login: int
    account_id: str
    group: str
    password: str
    balance: Decimal = Decimal(0)
    trade_disabled: bool = False
    balance_comments: list[str] = field(default_factory=list)


class FakeMt5:
    def __init__(self, currency: str = "USD", groups: tuple[str, ...] = ("demo\\prop",)) -> None:
        self.currency = currency
        self.groups = groups
        self.users: dict[int, _User] = {}
        self.open: dict[int, Mt5Position] = {}
        self.history: list[Mt5Deal] = []
        self.prices = dict(DEFAULT_PRICES)
        self.now: Callable[[], datetime] = lambda: datetime.now(UTC)
        self._logins = itertools.count(500_001)
        self._tickets = itertools.count(1)
        self._lock = threading.RLock()
        self._subscribers: list[Callable[[Mt5Deal], None]] = []
        self._failures: dict[str, int] = {}

    # Test and dev controls

    def fail_next(self, op: str, times: int = 1) -> None:
        """Make the next `times` calls of `op` raise Mt5Error."""
        with self._lock:
            self._failures[op] = self._failures.get(op, 0) + times

    def _maybe_fail(self, op: str) -> None:
        if self._failures.get(op, 0) > 0:
            self._failures[op] -= 1
            raise Mt5Error(f"{op} failed (fake)")

    def password_of(self, login: int) -> str:
        return self.users[login].password

    def open_position(
        self, login: int, symbol: str, side: Literal["buy", "sell"], volume: float
    ) -> Mt5Position:
        with self._lock:
            user = self.users[login]
            if user.trade_disabled:
                raise Mt5Error("trade disabled")
            ticket = next(self._tickets)
            pos = Mt5Position(ticket, login, symbol, side, volume, self.prices[symbol], self.now())
            self.open[ticket] = pos
            deal = self._deal(pos, side)
        self._publish(deal)
        return pos

    def set_price(self, symbol: str, price: float) -> None:
        with self._lock:
            self.prices[symbol] = price

    def _deal(self, pos: Mt5Position, side: Literal["buy", "sell"]) -> Mt5Deal:
        deal = Mt5Deal(
            ticket=next(self._tickets),
            login=pos.login,
            position_id=pos.ticket,
            symbol=pos.symbol,
            side=side,
            volume=pos.volume,
            price=self.prices[pos.symbol],
            time=self.now(),
        )
        self.history.append(deal)
        return deal

    def _publish(self, deal: Mt5Deal) -> None:
        for on_deal in list(self._subscribers):
            on_deal(deal)

    def _profit(self, pos: Mt5Position) -> Decimal:
        sign = 1 if pos.side == "buy" else -1
        spec = SYMBOLS[pos.symbol]
        move = self.prices[pos.symbol] - pos.price_open
        return Decimal(str(round(sign * move * pos.volume * spec.contract_size, 2)))

    def _view(self, u: _User) -> Mt5User:
        floating = sum(
            (self._profit(p) for p in self.open.values() if p.login == u.login), Decimal(0)
        )
        return Mt5User(
            u.login, u.account_id, u.group, u.trade_disabled, u.balance, u.balance + floating
        )

    # Mt5Client

    def group_currency(self, group: str) -> str:
        if group not in self.groups:
            raise Mt5Error(f"no group {group}")
        return self.currency

    def find_user(self, account_id: str) -> Mt5User | None:
        with self._lock:
            self._maybe_fail("find_user")
            for u in self.users.values():
                if u.account_id == account_id:
                    return self._view(u)
            return None

    def linked_users(self) -> list[Mt5User]:
        with self._lock:
            return [self._view(u) for u in self.users.values() if u.account_id]

    def add_user(self, account_id: str, group: str, leverage: int, password: str) -> int:
        with self._lock:
            self._maybe_fail("add_user")
            login = next(self._logins)
            self.users[login] = _User(login, account_id, group, password)
            return login

    def set_password(self, login: int, password: str) -> None:
        with self._lock:
            self._maybe_fail("set_password")
            self.users[login].password = password

    def has_balance_deal(self, login: int, comment: str) -> bool:
        with self._lock:
            return comment in self.users[login].balance_comments

    def balance(self, login: int, amount: Decimal, comment: str) -> None:
        with self._lock:
            self._maybe_fail("balance")
            user = self.users[login]
            user.balance += amount
            user.balance_comments.append(comment)
            # The call went through; the answer may still be lost.
            self._maybe_fail("balance_answer")

    def set_trade_disabled(self, login: int, disabled: bool) -> None:
        with self._lock:
            self._maybe_fail("set_trade_disabled")
            self.users[login].trade_disabled = disabled

    def positions(self, login: int) -> list[Mt5Position]:
        with self._lock:
            return [p for p in self.open.values() if p.login == login]

    def close_position(self, login: int, ticket: int) -> bool:
        with self._lock:
            self._maybe_fail("close_position")
            pos = self.open.get(ticket)
            if pos is None or pos.login != login:
                return False
            del self.open[ticket]
            self.users[login].balance += self._profit(pos)
            deal = self._deal(pos, "sell" if pos.side == "buy" else "buy")
        self._publish(deal)
        return True

    def deals(self, login: int, since: datetime) -> list[Mt5Deal]:
        with self._lock:
            return [d for d in self.history if d.login == login and d.time >= since]

    def symbol(self, name: str) -> Mt5Symbol:
        spec = SYMBOLS.get(name)
        if spec is None:
            raise Mt5Error(f"no symbol {name}")
        return spec

    def subscribe_deals(self, on_deal: Callable[[Mt5Deal], None]) -> None:
        with self._lock:
            self._subscribers.append(on_deal)

    def unsubscribe_all(self) -> None:
        """A bridge restart: its sinks go away."""
        with self._lock:
            self._subscribers.clear()
