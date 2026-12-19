"""The MT5 bridge service: webhook in, MT5 calls out, Ingest feed (later slices)."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI

from mt5_bridge import telemetry
from mt5_bridge.modules.mt5.client import Mt5Client
from mt5_bridge.modules.mt5.fake import FakeMt5
from mt5_bridge.modules.webhook.router import webhook_router
from mt5_bridge.modules.webhook.service import Bridge, BridgeConfig
from mt5_bridge.settings import Settings


class ConfigError(Exception):
    """The bridge cannot run with this configuration."""


def check_config(settings: Settings, client: Mt5Client) -> None:
    currency = client.group_currency(settings.mt5_group)
    if currency != settings.firm_currency:
        raise ConfigError(
            f"MT5 group {settings.mt5_group} uses {currency}, "
            f"the firm uses {settings.firm_currency}."
        )


def make_client(settings: Settings) -> Mt5Client:
    if settings.mt5_client == "fake":
        return FakeMt5(currency=settings.firm_currency, groups=(settings.mt5_group,))
    raise ConfigError("MT5_CLIENT=manager needs the Manager API client, not built yet.")


def create_app(settings: Settings, client: Mt5Client) -> FastAPI:
    check_config(settings, client)
    bridge = Bridge(
        client,
        BridgeConfig(settings.mt5_group, settings.mt5_leverage, settings.firm_currency),
    )
    keys = [settings.bridge_key.get_secret_value()]
    if settings.bridge_key_previous is not None:
        keys.append(settings.bridge_key_previous.get_secret_value())

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncGenerator[None]:
        yield

    app = FastAPI(title="PropfirmCore MT5 bridge", lifespan=lifespan)
    app.state.bridge = bridge
    app.include_router(webhook_router(bridge, keys))

    @app.get("/health", operation_id="getHealth")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    telemetry.setup(app)
    return app


def run() -> None:
    settings = Settings()
    app = create_app(settings, make_client(settings))
    uvicorn.run(app, host="0.0.0.0", port=settings.port)  # noqa: S104
