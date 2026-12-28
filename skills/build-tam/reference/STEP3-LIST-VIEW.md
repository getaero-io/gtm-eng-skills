# Step 3 "list ready" view

The final screen of the TAM page, shown once `base.starter.status === "ready"`: the list with real logos, then what to do with it (export, a Deepline workflow, an inbound filter). To fill it, you need "Data" and "Requests". The rest is for changing the view itself.

## Data (Claude writes it; the page reads it defensively, so anything can be missing)

`starterRows[i]`: { id, order, name, domain, logo (data URI or empty), linkedin_url, location, size ("11–50 employees"), industry, founded (year), segment (a segment name from the plan), source ("Spot-checked by you" | "Pulled now" | "Found while testing"), signals: [{kind: "funding"|"plg"|"founder"|"rules", text, source}], summary (one line about what they do) }.
Example signals: {kind:"funding", text:"Series B"}, {kind:"plg", text:"Free trial, self-serve sign-up"}, {kind:"founder", text:"CEO posted 3 days ago"}.

`base.starter`: { status: "ready", count, csv_path, spent_usd }.
`base.filters`: the TAM definition rows: {label, mode: include|exclude, field, cost_per_account_usd}.
`base.total`: TAM size. `base.standing_rules`: [{label, definition, source}].
`base.workflow`: optional, the Claude-drafted workflow: { status: "drafting"|"ready"|"running"|"done", title, description, steps: [{name, detail, tool, cost_per_account_usd}], est_usd, rows, progress?, spent_usd?, result? }.
`base.inbound`: optional: { status: "setting_up"|"live"|"paused", source, action, notify, checked, fit, last_at }.

## Requests the page sends

- `{ request: "tam_build_workflow", description, rows }`: the user described what to do with the list. Claude drafts a Deepline workflow (a "play"), writes base.workflow (status "ready", with steps and est_usd), and runs it only after approval.
- `{ request: "tam_run_workflow", est_usd }`: run the drafted workflow. Set status `running` (with `progress`), then `done` with `spent_usd` and `result`.
- `{ request: "tam_setup_inbound", source, action, notify }`: set up a Deepline workflow that checks every new inbound lead against this TAM definition. source is one of "HubSpot", "Salesforce", "Webhook / form", "Paste a CSV"; action is one of "Tag fit / not fit", "Route fit leads to Slack", "Enrich fit leads". notify is free text, e.g. "#sales". Quote the per-lead cost first, and ask before connecting a CRM or turning anything on. It is also sent to resume a paused check.
- `{ request: "tam_pause_inbound" }`: pause the inbound check and set `base.inbound.status`.

## Structure

Three parts render in order inside step 3 once `base.starter.status === "ready"`: `ltView()` (table, classes `lt-`), `wfView()` (workflow builder, `wf-`), `ibView()` (inbound filter, `ib-`). Each keeps its UI state in module-level variables so a `render()` keeps it.

## Design principles

- The list is the hero. The first screen should show real companies with real logos, not chrome. Everything else is a calm next step underneath it.
- One idea per surface. No dashboards of tiles, no badges for the sake of badges, and no restated numbers.
- Every company row shows _why_ it's on the list in a few words (the evidence), because that's what makes the list trustworthy.
- Next steps read as plain verbs with a price: "Find the office manager and a verified email · ~\$0.09 an account". Show what it costs before anyone clicks.
- Quiet confidence: neutral surfaces, one accent (the page's fit green), generous spacing, crisp 13–14px UI type, tabular numbers.
- Works at 400px wide (a phone) and at about 700px beside a chat. No sideways page scroll; a wide table scrolls inside its own wrapper with a sticky first column.

## The page's design system (reuse it; don't invent a new look)

Tokens are CSS variables defined for light and dark:

- Surfaces and text: --bg, --surface, --fg, --muted, --faint, --line, --line-strong, --hover, --sunk.
- Accents: --brand / --on-brand (near-black / near-white), --fit (green), --fit-soft, --fit-soft-2, --fit-ink, --fit-line, --nofit, --nofit-soft, --nofit-ink, --amber-soft, --amber-ink.
- Effects: --shadow, --shadow-lift, --img-outline, --ease-out.
- Type: --sans ("Instrument Sans") and --mono.
  Classes:
- Layout: `.card` (surface, radius 16, shadow, padding 18/20, flex column, gap 12) and `.ctitle` (row: h2 14px/600 on the left, a muted 12px span on the right). `.col` is a flex column with gap 16.
- Buttons: `.b` (44px button), `.b.dark` (primary), `.b.green`, `.b.ghost`, `.btns` (wrapping row of buttons) and `.link` (quiet text button).
- Pills: `.pill`, `.pill.inc` (green), `.pill.neutral`, `.pill.amber`.
- Text: `.fine` (12.5px muted text), `.txt` / `.area` (16px inputs; .area is a textarea), and `.waiting.shimmer` with a child `<i class="dotp">` for a pending line.
  Helpers in scope (plain JS inside one `{ }` block):
- `$(id)`; `el(tag, className, text)`, which always sets textContent and never HTML; `btn(className, text, onclick, id)`; `icon(element, I.name)`, which prepends a static SVG.
- Icons available as I.\*: info, pencil, x, check, plus, minus, spark, pin, bldg, users, cal, text, link, tag, chat, flag, dot, globe, li (LinkedIn), lock, copy, undo.
- Formatting: `fmt(n)` (1,234), `usd(n)` ("\$8", "\$0.12"), `str(x)`, `arr(x)`, `title(s)` (Title Case), `shortLoc(loc)` ("Austin, United States").
- Links: `siteUrl(domain)` gives "https://…" or "" and `liUrl(url)` gives a LinkedIn https URL or "".
- Logos: `initials(name)` and `hueFor(segment)` give a colour for an initials tile. Logos are only allowed as `data:image/(png|jpeg|webp|gif);base64,…` strings (validate with that regex); otherwise show an initials tile.
- `send(data, okText)` posts a request to the chat (the page's only way to ask Claude to do something) and shows a toast. `toast(text)`.
- `render()` redraws everything. Module-level state survives a render; local DOM doesn't. Keep UI state (search text, sort, open row, draft text) in module-level `let` variables and restore focus by stable ids.
- `base` is the live tam/current document. `starterRows` is the array of starter rows (or null while loading).
- Security: all data is text. Never use innerHTML with data and never build HTML strings from data. Use el()/textContent only.
- A11y: real buttons, 44px targets, visible focus (the page already styles :focus-visible), aria-labels on icon-only buttons, motion off under prefers-reduced-motion.
