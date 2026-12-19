"""What each bridge event does on MT5. Every action looks in MT5 before it
acts, so a retry or a resend of the same message changes nothing more
(packages/specs/bridge.qnt)."""

import asyncio
import secrets
import string
from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal

from contracts.models import (
    AccountDeposited,
    AccountFrozen,
    AccountProvisioned,
    AccountUnfrozen,
    AccountWithdrawn,
    BridgeEvent,
    BridgeProvisioned,
    PositionClosed,
)
from opentelemetry import trace

from mt5_bridge.modules.mt5.client import Mt5Client, Mt5User, deal_comment
from mt5_bridge.money import to_major


class UnknownAccount(Exception):
    """No MT5 user carries this trading account id."""


class CurrencyMismatch(Exception):
    """The event's currency is not the MT5 group's."""


@dataclass(frozen=True)
class BridgeConfig:
    group: str
    leverage: int
    currency: str


def new_password() -> str:
    """MT5 wants upper and lower case, a digit and a symbol."""
    alphabet = string.ascii_letters + string.digits
    body = "".join(secrets.choice(alphabet) for _ in range(12))
    return f"{body}A1a#"


def _event() -> trace.Span:
    return trace.get_current_span()


class Bridge:
    def __init__(self, client: Mt5Client, config: BridgeConfig) -> None:
        self.client = client
        self.config = config
        # One event at a time per account: two copies of a message must not
        # both find "not applied yet".
        self._locks: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
        # accountId -> login. A restart loses it; MT5 holds the truth.
        self.cache: dict[str, int] = {}

    async def _user(self, account_id: str) -> Mt5User:
        user = await asyncio.to_thread(self.client.find_user, account_id)
        if user is None:
            raise UnknownAccount(account_id)
        self.cache[account_id] = user.login
        _event().set_attribute("app.mt5.login", user.login)
        return user

    async def handle(self, event: BridgeEvent, message_id: str) -> BridgeProvisioned | None:
        e = event.root
        account_id = e.data.accountId
        span = _event()
        span.set_attributes(
            {
                "app.bridge.action": e.type,
                "app.bridge.webhook_id": message_id,
                "app.trading_account.id": account_id,
            }
        )
        async with self._locks[account_id]:
            match e:
                case AccountProvisioned():
                    return await self._provision(e)
                case AccountWithdrawn() | AccountDeposited():
                    await self._money(e, message_id)
                case AccountFrozen() | AccountUnfrozen():
                    user = await self._user(account_id)
                    await asyncio.to_thread(
                        self.client.set_trade_disabled,
                        user.login,
                        isinstance(e, AccountFrozen),
                    )
                case PositionClosed():
                    user = await self._user(account_id)
                    closed = await asyncio.to_thread(
                        self.client.close_position, user.login, int(e.data.positionId)
                    )
                    span.set_attribute("app.bridge.position_was_open", closed)
        return None

    def _check_currency(self, currency: str) -> None:
        if currency != self.config.currency:
            raise CurrencyMismatch(currency)

    async def _provision(self, e: AccountProvisioned) -> BridgeProvisioned:
        self._check_currency(e.data.currency)
        password = new_password()
        user = await asyncio.to_thread(self.client.find_user, e.data.accountId)
        if user is None:
            login = await asyncio.to_thread(
                self.client.add_user,
                e.data.accountId,
                self.config.group,
                self.config.leverage,
                password,
            )
        else:
            # A retry: same user, fresh password, so the core's copy works.
            login = user.login
            await asyncio.to_thread(self.client.set_password, login, password)
            _event().set_attribute("app.bridge.deduped", True)
        self.cache[e.data.accountId] = login
        # The starting balance, once per account.
        comment = deal_comment(f"init:{e.data.accountId}")
        if not await asyncio.to_thread(self.client.has_balance_deal, login, comment):
            amount = to_major(e.data.balance, e.data.currency)
            await asyncio.to_thread(self.client.balance, login, amount, comment)
        _event().set_attribute("app.mt5.login", login)
        return BridgeProvisioned(login=str(login), password=password)

    async def _money(self, e: AccountWithdrawn | AccountDeposited, message_id: str) -> None:
        self._check_currency(e.data.currency)
        user = await self._user(e.data.accountId)
        comment = deal_comment(message_id)
        if await asyncio.to_thread(self.client.has_balance_deal, user.login, comment):
            _event().set_attribute("app.bridge.deduped", True)
            return
        amount = to_major(e.data.amount, e.data.currency)
        signed = -amount if isinstance(e, AccountWithdrawn) else amount
        await asyncio.to_thread(self.client.balance, user.login, Decimal(signed), comment)
