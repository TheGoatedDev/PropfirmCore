"""What the bridge needs from an MT5 server. `ManagerApiClient` talks to a real
one through the Manager API (Windows only); `FakeMt5` stands in everywhere else.

Calls are blocking, like the Manager API; the bridge runs them in a thread.
"""

import hashlib
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Literal, Protocol

# MT5 keeps 32-char deal comments (unverified): longer keys go in hashed.
COMMENT_MAX = 31


def deal_comment(key: str) -> str:
    """The balance-deal comment that marks one operation, within MT5's limit."""
    if len(key) <= COMMENT_MAX:
        return key
    return "h:" + hashlib.sha256(key.encode()).hexdigest()[: COMMENT_MAX - 2]


@dataclass(frozen=True)
class Mt5User:
    login: int
    account_id: str
    group: str
    trade_disabled: bool
    balance: Decimal
    equity: Decimal


@dataclass(frozen=True)
class Mt5Position:
    ticket: int
    login: int
    symbol: str
    side: Literal["buy", "sell"]
    volume: float
    price_open: float
    opened_at: datetime


@dataclass(frozen=True)
class Mt5Deal:
    """A trade deal. Balance operations are not trade deals and never show here."""

    ticket: int
    login: int
    position_id: int
    symbol: str
    side: Literal["buy", "sell"]
    volume: float
    price: float
    time: datetime


@dataclass(frozen=True)
class Mt5Symbol:
    name: str
    path: str
    contract_size: float
    tick_size: float
    currency_profit: str


class Mt5Error(Exception):
    """An MT5 call failed. The bridge answers 502, so the core retries."""


class Mt5Client(Protocol):
    def group_currency(self, group: str) -> str: ...

    def find_user(self, account_id: str) -> Mt5User | None:
        """The user carrying this trading account id, if any."""
        ...

    def linked_users(self) -> list[Mt5User]:
        """Every user that carries a trading account id."""
        ...

    def add_user(self, account_id: str, group: str, leverage: int, password: str) -> int:
        """Create a user carrying `account_id`; returns its login."""
        ...

    def set_password(self, login: int, password: str) -> None: ...

    def has_balance_deal(self, login: int, comment: str) -> bool: ...

    def balance(self, login: int, amount: Decimal, comment: str) -> None:
        """A balance operation: positive deposits, negative withdraws."""
        ...

    def set_trade_disabled(self, login: int, disabled: bool) -> None: ...

    def positions(self, login: int) -> list[Mt5Position]: ...

    def close_position(self, login: int, ticket: int) -> bool:
        """Close at market. False when no such position is open."""
        ...

    def deals(self, login: int, since: datetime) -> list[Mt5Deal]:
        """Trade deals at or after `since`, oldest first."""
        ...

    def symbol(self, name: str) -> Mt5Symbol: ...

    def subscribe_deals(self, on_deal: Callable[[Mt5Deal], None]) -> None:
        """Call `on_deal` for each new trade deal, from any thread."""
        ...
