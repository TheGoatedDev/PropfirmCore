"""The signed webhook endpoint the core's `webhook` bridge POSTs to."""

from contracts.models import BridgeEvent
from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from standardwebhooks import Webhook, WebhookVerificationError

from mt5_bridge.modules.mt5.client import Mt5Error
from mt5_bridge.problem import problem

from .service import Bridge, CurrencyMismatch, UnknownAccount


def webhook_router(bridge: Bridge, keys: list[str]) -> APIRouter:
    signers = [Webhook(k.encode()) for k in keys]
    router = APIRouter()

    async def verified(request: Request) -> tuple[BridgeEvent, str]:
        body = await request.body()
        headers = dict(request.headers)
        for signer in signers:
            try:
                payload = signer.verify(body, headers)
            except WebhookVerificationError:
                continue
            break
        else:
            raise _Problem(401, "bad_signature", "Signature missing or wrong.")
        try:
            event = BridgeEvent.model_validate(
                {"type": payload.get("type"), "data": payload.get("data")}
            )
        except ValidationError as err:
            raise _Problem(400, "invalid_event", str(err)) from err
        return event, headers["webhook-id"]

    @router.post("/", operation_id="receiveBridgeEvent", response_model=None)
    async def receive(request: Request) -> Response:
        try:
            event, message_id = await verified(request)
            out = await bridge.handle(event, message_id)
        except _Problem as p:
            return problem(p.status, p.code, p.detail)
        except UnknownAccount as err:
            return problem(404, "unknown_account", f"No MT5 user for trading account {err}.")
        except CurrencyMismatch as err:
            return problem(422, "currency_mismatch", f"MT5 group currency is not {err}.")
        except Mt5Error as err:
            return problem(502, "mt5_failed", str(err))
        if out is None:
            return Response(status_code=204)
        return JSONResponse(out.model_dump())

    return router


class _Problem(Exception):
    def __init__(self, status: int, code: str, detail: str) -> None:
        self.status, self.code, self.detail = status, code, detail
