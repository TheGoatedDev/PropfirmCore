"""Dev control for FakeMt5: trade, move prices and inject failures by HTTP.
Mounted only when MT5_CLIENT=fake."""

from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .client import Mt5Error
from .fake import FakeMt5


class OpenBody(BaseModel):
    accountId: str
    symbol: str = "EURUSD"
    side: Literal["buy", "sell"] = "buy"
    volume: float = 0.1


class PriceBody(BaseModel):
    symbol: str
    price: float


class FailBody(BaseModel):
    op: str
    times: int = 1


def dev_router(mt5: FakeMt5) -> APIRouter:
    router = APIRouter(prefix="/dev", tags=["dev"])

    def login_of(account_id: str) -> int:
        user = mt5.find_user(account_id)
        if user is None:
            raise HTTPException(404, f"no MT5 user for {account_id}")
        return user.login

    @router.post("/positions", operation_id="devOpenPosition")
    def open_position(body: OpenBody) -> dict[str, int]:
        try:
            pos = mt5.open_position(login_of(body.accountId), body.symbol, body.side, body.volume)
        except Mt5Error as err:
            raise HTTPException(409, str(err)) from err
        return {"ticket": pos.ticket}

    @router.post("/positions/{ticket}/close", operation_id="devClosePosition")
    def close_position(ticket: int) -> dict[str, bool]:
        pos = mt5.open.get(ticket)
        if pos is None:
            raise HTTPException(404, "not open")
        return {"closed": mt5.close_position(pos.login, ticket)}

    @router.post("/prices", operation_id="devSetPrice")
    def set_price(body: PriceBody) -> dict[str, float]:
        mt5.set_price(body.symbol, body.price)
        return {body.symbol: body.price}

    @router.post("/fail", operation_id="devFailNext")
    def fail_next(body: FailBody) -> dict[str, int]:
        mt5.fail_next(body.op, body.times)
        return {body.op: body.times}

    @router.post("/sinks/drop", operation_id="devDropSinks", status_code=204)
    def drop_sinks() -> None:
        """Deals stop reaching the live feed, as after a lost connection. Reconcile backfills."""
        mt5.unsubscribe_all()

    @router.get("/state", operation_id="devState")
    def state() -> dict[str, object]:
        return {
            "users": [
                {
                    "login": u.login,
                    "accountId": u.account_id,
                    "balance": str(u.balance),
                    "equity": str(u.equity),
                    "tradeDisabled": u.trade_disabled,
                    "positions": [
                        {"ticket": p.ticket, "symbol": p.symbol, "side": p.side, "volume": p.volume}
                        for p in mt5.positions(u.login)
                    ],
                }
                for u in mt5.linked_users()
            ]
        }

    return router
