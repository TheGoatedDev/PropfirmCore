# web-availability-burn

## What it means

More than the budgeted share of page or server-function requests to a web
server (`propfirmcore-trader-web` or `propfirmcore-admin-web`) returned a 5xx.
Visitors see a blank page or an error instead of the app shell.

## First three queries

1. 5xx events in the window, grouped by `service.name` and `url.path`.
2. The same events grouped by `error.type` and `service.version`, to spot a bad deploy.
3. For the top group, `app.http_client.duration_ms` and the child fetch spans, to see whether the API calls for the session or brand are slow.

## Known causes and fixes

- The API is down or slow: the session and brand fetches give up (2 s and 500 ms) and pages still render, so this alone should not burn. If it does, check `api-availability-burn` first.
- A new `error.type` after a deploy: roll back to the previous `service.version`.
- Many `app.brand.cache` `error` values with 5xx: the brand response failed validation in a new release; check `GET /v1/firm/brand`.
