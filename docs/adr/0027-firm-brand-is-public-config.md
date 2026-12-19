---
status: narrowed by ADR-0033
---

# The Firm brand is public Firm config

PropfirmCore is white-labelled: traders see the firm, never PropfirmCore. The apps need the firm's name, logos and favicon before anyone signs in, so the sign-in page can show them. `GET /v1/firm` needs `firm:read`, so it cannot serve them.

The Brand is a `brand` object in `FirmConfig`. It is stored as one `brand` jsonb column on the `firm` row, and `PUT /v1/firm` and the config file carry it. The column defaults to `{}`, so older config files still parse. An Admin edits it on `/firm/branding` with the existing `firm:write` Permission. The name stays the Firm's `name`.

`GET /v1/firm/brand` takes no session and returns only brand fields, with an ETag and `Cache-Control: no-cache`. The web apps' servers fetch it and render the title, favicon and tokens into the HTML shell, so even a first visit paints branded (see ADR 0028). When the API is slow or down, the shell ships neutral and the browser fetches the brand itself.

Logo and favicon fields are URLs, not uploads. Each must be `https://` or a same-origin path starting with `/`. `data:`, `http:`, `javascript:` and protocol-relative URLs are refused, because the sign-in page is public.

A Brand may set one `color` (`#rrggbb`) and a `defaultMode` (`light`, `dark` or `system`, default `system`). `resolveTheme` in `@propfirmcore/contracts/brand` derives `brand`, `primary` and `ring` from the colour for both modes: light mode uses the hex as given, dark mode keeps the hue and lifts OKLCH lightness to between 0.72 and 0.9. Each gets a near-white or near-black foreground, whichever reads better. The route returns the resolved tokens, and the apps write them into one `<style id="firm-brand">`, with `:root:not(.dark)` and `:root.dark` so light overrides never reach dark mode. `defaultMode` applies only until a visitor picks a mode with the toggle.

An Admin may also override surface tokens per mode (`tokens.light`, `tokens.dark`, `#rrggbb` each) and the corner `radius` in rem. Overrides apply after the derived colour. Only the surface and identity tokens are on the allowlist: `background`, `foreground`, `card`, `popover`, `primary`, `secondary`, `muted`, `accent`, `brand` (each with its `-foreground`), `border`, `input` and `ring`. Status tokens (`success`, `warning`, `destructive`, `flag`, `info`) and chart fills stay fixed. They carry pass, fail, warn and flag, and they were checked for contrast and colour-blind separation. The admin editor shows each mode's tokens, a contrast list, and a live preview built from the real `packages/ui` components.

Saving refuses a Brand whose resolved theme fails WCAG 2.2 AA: text pairs need 4.5:1, and `primary` and `brand` on `background` need 3:1. The 422 points at `brand.color` or the token that failed. The colour maths (sRGB, OKLCH, contrast) is about 60 lines in `contracts/brand/color.ts`; a test keeps its copy of the shipped tokens in step with `globals.css`.

Rejected: a `localStorage` copy painted by an inline script (a first visit still flashed neutral), baking it in at build time (an Admin edit would need a rebuild), storing uploads in Postgres (a new upload route for little gain on a self-hosted stack), and a separate brand table (it would split one Firm's config across two writes).
