"""MT5 deals and account state as Ingest fills and snapshots."""

from dataclasses import dataclass
from datetime import datetime

from contracts.models import Class, Fill, Side, SnapshotWire

from mt5_bridge.modules.mt5.client import Mt5Deal, Mt5Position, Mt5Symbol, Mt5User
from mt5_bridge.money import to_minor


@dataclass(frozen=True)
class SymbolClasses:
    """Symbol path prefixes to asset classes; anything else is fx."""

    prefixes: tuple[tuple[str, Class], ...] = ()

    @classmethod
    def parse(cls, text: str) -> SymbolClasses:
        """`Crypto\\=crypto,Futures\\=futures` -> prefixes, longest first."""
        pairs: list[tuple[str, Class]] = []
        for item in filter(None, (p.strip() for p in text.split(","))):
            prefix, _, name = item.rpartition("=")
            if not prefix:
                raise ValueError(f"symbol class {item!r} needs prefix=class")
            pairs.append((prefix, Class(name)))
        return cls(tuple(sorted(pairs, key=lambda p: -len(p[0]))))

    def of(self, spec: Mt5Symbol) -> Class:
        for prefix, klass in self.prefixes:
            if spec.path.startswith(prefix):
                return klass
        return Class.fx


def fill_id(server: str, deal: Mt5Deal) -> str:
    return f"mt5:{server}:deal:{deal.ticket}"


def to_fill(server: str, deal: Mt5Deal, spec: Mt5Symbol, classes: SymbolClasses) -> Fill:
    """`qty` is lots; `multiplier` is the contract size."""
    return Fill.model_validate(
        {
            "externalId": fill_id(server, deal),
            "positionId": str(deal.position_id),
            "symbol": deal.symbol,
            "class": classes.of(spec),
            "qty": deal.volume,
            "price": deal.price,
            "side": Side(deal.side),
            "ts": deal.time,
            "multiplier": spec.contract_size,
            "tickSize": spec.tick_size,
            "currency": spec.currency_profit,
        }
    )


def to_snapshot(
    server: str,
    user: Mt5User,
    positions: list[tuple[Mt5Position, Mt5Symbol]],
    classes: SymbolClasses,
    currency: str,
    now: datetime,
) -> SnapshotWire:
    """Equity and balance in minor units of the firm currency. A sell is negative qty."""
    return SnapshotWire.model_validate(
        {
            "externalId": f"mt5:{server}:snap:{user.login}:{int(now.timestamp() * 1000)}",
            "equity": to_minor(user.equity, currency),
            "balance": to_minor(user.balance, currency),
            "currency": currency,
            "ts": now,
            "positions": [
                {
                    "id": str(p.ticket),
                    "symbol": p.symbol,
                    "class": classes.of(spec),
                    "qty": p.volume if p.side == "buy" else -p.volume,
                    "avgPrice": p.price_open,
                    "openedAt": p.opened_at,
                    "closedAt": None,
                }
                for p, spec in positions
            ],
        }
    )
