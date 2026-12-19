"""The MT5 bridge service: webhook in, MT5 calls out, Ingest feed (later slices)."""

import asyncio
import sys
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import timedelta

import httpx
import uvicorn
from fastapi import FastAPI

from mt5_bridge import telemetry
from mt5_bridge.modules.ingest.core import CoreIngest, core_http
from mt5_bridge.modules.ingest.feed import Feed
from mt5_bridge.modules.ingest.mapping import SymbolClasses
from mt5_bridge.modules.mt5.client import Mt5Client
from mt5_bridge.modules.mt5.dev import dev_router
from mt5_bridge.modules.mt5.fake import FakeMt5
from mt5_bridge.modules.reconcile.service import Reconcile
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
        return FakeMt5(
            currency=settings.fake_mt5_currency or settings.firm_currency,
            groups=(settings.mt5_group,),
        )
    from mt5_bridge.modules.mt5.manager import ManagerApiClient

    return ManagerApiClient(
        server=settings.mt5_server,
        login=settings.mt5_login,
        password=settings.mt5_password.get_secret_value(),
        group=settings.mt5_group,
    )


def create_app(
    settings: Settings, client: Mt5Client, http: httpx.AsyncClient | None = None
) -> FastAPI:
    """`http` talks to the core's Ingest; tests pass one. Without it, no feed runs."""
    check_config(settings, client)
    bridge = Bridge(
        client,
        BridgeConfig(settings.mt5_group, settings.mt5_leverage, settings.firm_currency),
    )
    keys = [settings.bridge_key.get_secret_value()]
    if settings.bridge_key_previous is not None:
        keys.append(settings.bridge_key_previous.get_secret_value())

    feed: Feed | None = None
    reconcile: Reconcile | None = None
    if http is not None:
        core = CoreIngest(http)
        feed = Feed(
            client,
            core,
            server=settings.mt5_server_id,
            currency=settings.firm_currency,
            classes=SymbolClasses.parse(settings.symbol_classes),
        )
        reconcile = Reconcile(
            client, feed, core, lookback=timedelta(seconds=settings.reconcile_lookback_s)
        )

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncGenerator[None]:
        if feed is None or reconcile is None:
            yield
            return
        feed.start()
        tasks = [
            asyncio.create_task(feed.run(settings.snapshot_interval_s)),
            asyncio.create_task(reconcile.run(settings.reconcile_interval_s)),
        ]
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()

    app = FastAPI(title="PropfirmCore MT5 bridge", lifespan=lifespan)
    app.state.bridge = bridge
    app.state.feed = feed
    app.state.reconcile = reconcile
    app.include_router(webhook_router(bridge, keys))
    if isinstance(client, FakeMt5):
        app.include_router(dev_router(client))

    @app.get("/health", operation_id="getHealth")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    telemetry.setup(app)
    return app


def run() -> None:
    """`mt5-bridge` serves; `mt5-bridge --check-config` checks the settings and MT5, then exits."""
    settings = Settings()
    if "--check-config" in sys.argv[1:]:
        check_config(settings, make_client(settings))
        print("config ok")
        return
    http = core_http(settings.core_url, settings.ingest_key.get_secret_value())
    app = create_app(settings, make_client(settings), http)
    uvicorn.run(app, host="0.0.0.0", port=settings.port)  # noqa: S104
