"""The core's HTTP Ingest, as the Broker: Bearer Ingest key, idempotency keys."""

from enum import Enum

import httpx
from contracts.models import Fill, SnapshotWire, TradingAccountWire


class Outcome(Enum):
    accepted = "accepted"
    # The account is frozen for a pending payout: send the fill again later.
    frozen = "frozen"
    # The core does not know the account: drop it.
    unknown = "unknown"
    # Network, 429 or 5xx: send again later.
    retry = "retry"


def _outcome(res: httpx.Response) -> Outcome:
    if res.is_success:
        return Outcome.accepted
    if res.status_code == 409:
        return Outcome.frozen
    if res.status_code == 404:
        return Outcome.unknown
    if res.status_code == 429 or res.status_code >= 500:
        return Outcome.retry
    # A 4xx the bridge caused: sending it again will not help.
    raise IngestRefused(res.status_code, res.text)


class IngestRefused(Exception):
    def __init__(self, status: int, body: str) -> None:
        super().__init__(f"ingest refused with {status}: {body[:500]}")
        self.status = status


class CoreIngest:
    def __init__(self, http: httpx.AsyncClient) -> None:
        self.http = http

    async def post_fill(self, account_id: str, fill: Fill) -> Outcome:
        body = {"fills": [fill.model_dump(mode="json", by_alias=True, exclude_unset=True)]}
        return await self._post(f"trading-accounts/{account_id}/fills", body, fill.externalId)

    async def post_snapshot(self, account_id: str, snap: SnapshotWire) -> Outcome:
        body = snap.model_dump(mode="json", by_alias=True, exclude_unset=True)
        return await self._post(f"trading-accounts/{account_id}/snapshots", body, snap.externalId)

    async def account(self, account_id: str) -> TradingAccountWire | None:
        res = await self.http.get(f"trading-accounts/{account_id}")
        if res.status_code == 404:
            return None
        res.raise_for_status()
        return TradingAccountWire.model_validate(res.json())

    async def _post(self, path: str, body: object, key: str) -> Outcome:
        try:
            res = await self.http.post(path, json=body, headers={"idempotency-key": key})
        except httpx.TransportError:
            return Outcome.retry
        return _outcome(res)


def core_http(core_url: str, ingest_key: str) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        base_url=f"{core_url.rstrip('/')}/v1/ingest/",
        headers={"authorization": f"Bearer {ingest_key}"},
        timeout=10,
    )
