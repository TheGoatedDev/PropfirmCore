"""RFC 9457 problem+json responses, with a `code`."""

from fastapi.responses import JSONResponse


def problem(status: int, code: str, detail: str) -> JSONResponse:
    return JSONResponse(
        {"type": "about:blank", "title": code.replace("_", " "), "status": status,
         "code": code, "detail": detail},
        status_code=status,
        media_type="application/problem+json",
    )  # fmt: skip
