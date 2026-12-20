import json
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import pytest
from contracts.models import BridgeProvisioned
from fastapi.testclient import TestClient
from mt5_bridge.main import create_app
from mt5_bridge.modules.mt5.fake import FakeMt5
from mt5_bridge.settings import Settings
from pydantic import SecretStr
from standardwebhooks import Webhook

KEY = "bridge-key"
GROUP = "demo\\prop"


@pytest.fixture
def settings() -> Settings:
    return Settings(
        core_url="http://core.test",
        ingest_key=SecretStr("ingest-key"),
        bridge_key=SecretStr(KEY),
        bridge_key_previous=SecretStr("old-key"),
        firm_currency="USD",
        mt5_client="fake",
        mt5_group=GROUP,
        _env_file=None,
    )


@pytest.fixture
def mt5() -> FakeMt5:
    return FakeMt5(currency="USD", groups=(GROUP,))


@pytest.fixture
def client(settings: Settings, mt5: FakeMt5) -> TestClient:
    return TestClient(create_app(settings, mt5))


Send = Callable[..., Any]


def signed_post(
    client: TestClient, type_: str, data: dict[str, Any], msg_id: str, key: str | None = KEY
) -> Any:
    """POST a bridge event the way the core does, signed with the Bridge key."""
    now = datetime.now(UTC)
    body = json.dumps({"type": type_, "timestamp": now.isoformat(), "data": data})
    headers = {
        "content-type": "application/json",
        "webhook-id": msg_id,
        "webhook-timestamp": str(int(now.timestamp())),
    }
    if key is not None:
        headers["webhook-signature"] = Webhook(key.encode()).sign(msg_id, now, body)
    return client.post("/", content=body, headers=headers)


@pytest.fixture
def send(client: TestClient) -> Send:
    def _send(type_: str, data: dict[str, Any], msg_id: str = "msg_1", key: str | None = KEY):
        return signed_post(client, type_, data, msg_id, key)

    return _send


def provision(send: Send, account_id: str = "acc1", balance: int = 5_000_000) -> BridgeProvisioned:
    res = send(
        "account.provisioned",
        {"accountId": account_id, "balance": balance, "currency": "USD"},
        msg_id=f"msg_prov_{account_id}",
    )
    assert res.status_code == 200, res.text
    return BridgeProvisioned.model_validate(res.json())
