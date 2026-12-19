from decimal import Decimal

from mt5_bridge.money import to_major, to_minor


def test_minor_units_follow_the_currency() -> None:
    assert to_major(12_345, "USD") == Decimal("123.45")
    assert to_major(12_345, "JPY") == Decimal(12_345)
    assert to_major(12_345, "KWD") == Decimal("12.345")
    assert to_minor(123.455, "USD") == 12_346
    assert to_minor(Decimal("-0.5"), "JPY") == -1
