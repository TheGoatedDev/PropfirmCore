# The Firm brand is public Firm config

PropfirmCore is white-labelled: traders see the firm, never PropfirmCore. The apps need the firm's name, logos and favicon before anyone signs in, so the sign-in page can show them. `GET /v1/firm` needs `firm:read`, so it cannot serve them.

The Brand is a `brand` object in `FirmConfig`. It is stored as one `brand` jsonb column on the `firm` row, and `PUT /v1/firm` and the config file carry it. The column defaults to `{}`, so older config files still parse. An Admin edits it on `/firm/branding` with the existing `firm:write` Permission. The name stays the Firm's `name`.

`GET /v1/firm/brand` takes no session and returns only brand fields, with an ETag and `Cache-Control: no-cache`. Both apps load it at start, keep the last copy in `localStorage` so a returning visitor sees the brand at once, and set the favicon and tab title from it.

Logo and favicon fields are URLs, not uploads. Each must be `https://` or a same-origin path starting with `/`. `data:`, `http:`, `javascript:` and protocol-relative URLs are refused, because the sign-in page is public.

Rejected: injecting the brand into `index.html` at serve time (the SPAs are static files behind Caddy), baking it in at build time (an Admin edit would need a rebuild), storing uploads in Postgres (a new upload route for little gain on a self-hosted stack), and a separate brand table (it would split one Firm's config across two writes).
