"""Bridge configuration, from the environment. A missing value stops startup."""

from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    port: int = 4100
    # Where the core API lives, and the Broker's Ingest key for it.
    core_url: str
    ingest_key: SecretStr
    # The Broker's Bridge key; the previous one is accepted during a rotation.
    bridge_key: SecretStr
    bridge_key_previous: SecretStr | None = None
    # The firm's currency. The MT5 group must use the same one.
    firm_currency: str = Field(pattern=r"^[A-Z]{3}$")

    mt5_client: Literal["manager", "fake"] = "manager"
    # Short name of the MT5 server, used in external ids (`mt5:<server>:...`).
    mt5_server_id: str = "mt5"
    mt5_server: str = ""
    mt5_login: int = 0
    mt5_password: SecretStr = SecretStr("")
    mt5_group: str
    mt5_leverage: int = 100
    # Symbol path prefixes to asset classes, e.g. `Crypto\\=crypto,Futures\\=futures`.
    # Anything else is fx.
    symbol_classes: str = ""
    # MT5_CLIENT=fake only: the fake group's currency, to try a mismatch. Default: the firm's.
    fake_mt5_currency: str | None = None

    snapshot_interval_s: float = 5.0
    reconcile_interval_s: float = 300.0
    # How far back the first reconcile after a start looks for missed deals.
    reconcile_lookback_s: float = 86_400.0
