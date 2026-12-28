# The interactive page

File: `templates/tam-page/index.html`, one self-contained file of about 230 KB. The only outside host it loads is Google Fonts (Instrument Sans). As a Claude artifact it uses the artifact's db, room and downloads. Everywhere else `scripts/tam_page.py` serves the same file and `local-bridge.js` stands in for them (see SKILL.md, "Where the page runs").

**How it talks to Claude:**

- **Sending requests.** The page never calls Deepline. Every action calls `room.sendToClaudeSession(payload, {deliver:"send", attachPresence:false})` synchronously inside the click. If that fails, it retries with `deliver:"stage"`, which puts the message in the user's message box.
  - The payload is always cleaned with `JSON.parse(JSON.stringify(...))`.
  - Every request is also written to `requests/latest` and to `requests/r-<timestamp>`, with `sent_at`, so several failed sends in a row aren't lost.
- **Reading results.** Claude writes results to the db, and the page re-renders from `onSnapshot`.
- **Errors.** Failures show the real error text in a toast at the bottom:
  - **Chat send failed, db copy saved:** "Saved on this page… Tell Claude: “check my TAM page”."
  - **db write failed:** the error text is shown, including when the chat send succeeded.
  - **Both failed:** the toast says both failed and asks the user to tell Claude in chat.
- **Safety and layout.**
  - Values from the db are always set as text. `innerHTML` is only used for static markup (icons, the keyboard hint).
  - Focus, caret position and list scroll positions are restored after every re-render.
  - Layout runs from 720px down to 360px. Touch targets are 44px and inputs are 16px.
  - It works in light and dark: `prefers-color-scheme`, with `data-theme="light|dark"` overrides.
  - `prefers-reduced-motion` turns off every animation.
- **Search tag.** Keep the `<meta name="claude:search">` tag.

## Screens

**Header (every step):**

- The step title, "How it works" (a dialog that opens on the first visit) and "Step N of 3".
- A 3-part progress bar and step buttons: Size your TAM · Spot-check accounts · Pull your starter list (phones: Size · Spot-check · Starter list).
  - The bar fills to the furthest step reached, the highest of the viewed step, `step` and `furthest_step`, so going back never looks like lost progress. The furthest part fills with its own progress: swipes done in step 2, pull status in step 3.
  - Reached steps and bar segments are clickable. Steps not reached yet are disabled.
- If `tam/current.step` goes up, the page jumps to that step.
- **Spend meter:** when `tam/current.budget` exists, a quiet "\$0.84 spent" link sits next to "Step N of 3" (on phones it replaces the step text).
  - Clicking it opens "Spend so far": the total and the `log` (newest first, up to 12). An entry's `detail` and `at` date show as its tooltip.
  - The panel ends with "Paid steps just run. Claude only asks first if the whole run would pass \$10." With a \$0 limit it says nothing paid runs without a yes.
  - There is no change-budget control.
- **The one approval prompt:** a box at the top of every step. It appears only when `budget.ask` exists, or when the user clicks a paid action that would pass the threshold.
  - It reads "This would bring the total to about $X, over your \$10 limit. Go ahead?" (with the run's own limit), with the reason and the estimate underneath.
  - **Go ahead** sends `tam_set_budget` with `threshold_usd` set to the suggested value.
  - **Not now** sends `tam_budget_declined` for a Claude-written ask. For a click-triggered ask it just closes, because nothing was sent yet.
- **Progress card:** `tam/current.phase` shows a card at the top of any step (see "Live progress").

### Step 1: Size your TAM

**Before the first number:** while `total` is null, step 1 shows only the progress card, or "Sizing your TAM…" when there is no `phase`.

**The number:**

- The big number and "companies in your TAM". When `total_status` is `approximate`, it gets a muted "~" and, beside it, "likely LO–HI" from `estimate.ci95` (or `total_ci95`), rounded to 2 significant figures. `total_note` is that range's hover text.
- Once `total` is set, `phase.text` shrinks to one quiet line under the number.
- **Segments** are a small donut beside the number, with a legend of names and counts. It shows with 2 or more counted segments. Hovering a name shows its `rule`.
- `crosscheck` is never shown. It is a silent sanity check for Claude.

**The funnel ("How we got there"):** applied and in-progress rows first, in order, then suggestions.

- **Each row:** a green **Include only** or red **Exclude** pill, `label`, and `count_after` on the right (with `~` when approximate). Every applied row after the first also shows "−N", the number it removed, worked out from the previous applied row. Under it is a bar of width `w`, hatched when approximate.
- **Why line:** every applied, non-estimated row with `evidence` shows "Why" plus the evidence on one line. Clicking it shows all of it.
- **Status pills:** Approximate, Can't measure yet, Counting…. `note` shows on approximate, unmeasurable, custom and unknown-field rows.
- **Estimated rows** (`field: "estimated"`): the page writes the line itself from `by_segment` (hits and n) and the row's range (`ci95_row` or `range`, else parsed from `note`), e.g. "54 of 367 sampled companies are venture-backed · likely 9,000–15,000". A later estimate reads "12 of the 54 venture-backed ones are product-led". `note` shows only when `by_segment` is missing.
- **Overlap:** with `estimate_overlap` and 2+ estimated rows, the last one gets an ⓘ button that opens a short explanation of why both were checked on the same companies. Labels come from the filter labels, not from the engine's `if_a` / `if_not_a`. Segments with fewer than 5 cases are hidden.
- **Estimating rows** (`status: "estimating"`, optional `progress` text): a dashed row with "Counting…" and a shimmer bar. Inline in Codex the row reads "Next", and the button under the filters reads **Refine the number first**: it sends `tam_looks_right` and stays on step 1. They are never sent back in `filters`.
- **Suggested rows** (`status: "proposed"`, or a category whose `status` is proposed): dashed, with "−N" from `would_remove` and a **Confirm** button. Payloads carry `proposed: true`. Rows whose category has `too_small: true` are hidden.
- **Unknown `field`:** the row renders read-only with a "Set by Claude" pill and no editor.

**Category rows:** clicking one (suggested or applied) opens that one group's card, never a checklist of all groups. See "The category card" below.

**Filter editor:** clicking any other row opens it inline, built from `tam/current.fields` (falling back to built-in defaults per field).

- **Mode switch:** an Include only / Exclude segmented switch with arrow-key support, showing only the modes the field allows. A single-mode field shows a fixed pill and "This filter can only include."
- **Controls by `control` type:**

  | `control`                    | Editor                                                                                                                                          |
  | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
  | `multi` (location, industry) | Selected chips, a search box and a checkbox list with compact counts. Enter picks a match. When nothing matches, it offers "Use “typed value”". |
  | `bands` (size)               | Toggle chips, plus "Headcount is stored in bands, so ranges snap to them."                                                                      |
  | `year_range` (founded)       | From / To, either one optional, with validation.                                                                                                |
  | `keywords`                   | A chip input. Enter or a comma adds a word; Backspace removes the last.                                                                         |
  | `domains`                    | A paste box. Input is cleaned (protocol, www and path stripped, invalid entries dropped, duplicates removed) and the count is shown.            |
  | `categories`                 | Checkbox cards with label, description, count (with "about" when approximate), examples and rule. Only for a new category filter.               |
  | `custom`                     | A text box, with Claude's rule shown underneath.                                                                                                |

- **"Reads as" preview:** shows the sentence the row will read, e.g. **Exclude** names containing “staffing”, “recruit”.
- **Save:**
  - sends `tam_update_filters` with the whole list and one change line;
  - marks the row "counting…";
  - greys the numbers and shows "Waiting for Claude to recount" until `tam/current.updated_at` changes.
- **Remove filter** is there on every row except the first.

**Add a filter** opens one words-first form:

- a text box ("Who should be in, or out?"), up to 5 idea chips from `tam/current.filter_ideas` that fill it, and **Add it**, which sends `tam_add_filter`. There is no Include/Exclude choice: Claude infers it. A "counting…" placeholder row shows until Claude recounts;
- a quiet "Or set a field:" row with Location, Industry, Company size, Founded, Name contains, Specific companies and Category (only when categories exist), leaving out fields already applied. Each opens its editor, whose button reads "Add and recount".

**Buttons under the funnel:**

- **Edit filters** sends `tam_change_filters`.
- **Next: spot-check →** sends `tam_looks_right`, switches straight to step 2 and shows a loading skeleton.

**Sample accounts:** a one-at-a-time strip of up to 8 companies from `tam/current.sample`, with ‹ N of M ›, dots, and arrow keys when focused.

- Each has its logo (or initials on the segment's colour), its name (linked only if the domain looks like a plain domain) and `summary` (or segment · size).
- It dims and reads "Refreshing for your new filters…" while a recount is pending, while an instant update is unconfirmed, or when `sample.for` doesn't match `updated_at`.
- **✓ / ✕** saves the rating to `swipes/sample-<domain>`. ✓ moves on. ✕ opens "Why not? (optional)" with **Exclude similar**, which sends `tam_exclude_similar`, and **Just this one**, which only saves the rating.
- The footer shows "N rated" and one **Send N to Claude** button, which sends `tam_sample_feedback` and marks those ratings `sent: true`. Unsent ratings also go along with `tam_looks_right` as `sample_ratings`.

**What Claude assumed:** a card listing each item in `assumptions`, with "Based on: <evidence>". "Not right?" opens a text box that sends `tam_correct_assumption`; the item then shows "Sent to Claude".

### Step 2: Spot-check accounts

**Loading:** a shimmer skeleton. After 10 seconds it reads "Still waiting for example accounts" and points to "check my TAM page".

**The card:**

- A banner coloured per segment, the logo or an initials tile, the segment tag, the name, a website link and a LinkedIn link:
  - the website is cleaned down to its hostname;
  - LinkedIn must parse as a URL on linkedin.com and is always opened over https.
- `summary`, then facts: location, size, industry, founded.
- "What we know": the evidence lines, each with its source.

**Flagged cards.** Every card in the deck is in the TAM; a flag is a doubt for the user to judge.

- The banner reads "In your TAM, but <label> · you decide", from `flag.label`, or from the flag's `kind` when there is no label. It is red for `confidence: "strong"` (or `"high"`) and amber for anything else.
- A box headed "Included for now. Claude's doubt:" lists the evidence with its sources.
- An editable box, "If you leave it out, why", is preloaded with `flag.reason`. Editing is tracked as `reason_edited`.
- **Kinds:** `competitor`, `chain`, `not_buyer`, `wrong_type`, `wrong_size` and `other`. Each has a firm and a tentative default label.

**Controls:**

- **Not a fit** / **Not sure** / **Fit**. On flagged cards: **Leave it out** / **Not sure** / **Keep it**.
- Drag to swipe, horizontal only, so vertical page scrolling still works.
- Keys: ← →, U for Not sure, ⌫ for Undo, Esc to close the category card. They are ignored while typing.
- **Undo** deletes `swipes/<id>` and restores the reason. If a category answer was already sent, the page says so.
- Account N of M, a tally, and a 3-colour progress bar.
- A "Why? (optional)" box on cards that aren't flagged.

**The category card** opens from **Leave it out** on a flagged card with `category_id`, from **Confirm**, or from a click on a category row.

- It shows `description` or `definition`, the rule, up to 5 `examples` (`[{name, domain}]` or strings; real companies from the TAM) and **one number**: the row's `would_remove`, falling back to `category.removes`. That number overrides an older `preview.removes`. It reads "Removes about N companies → total becomes M".
- **With `categories[].preview`** it also shows a sample list. Borderline rows are amber with their `why`, and each row has a **Keep this one** checkbox, which builds `keep_domains`.
- **Buttons:** **Exclude all N** · **Just this one** (cards only) · **Cancel**. Exclude all works without a preview. Cancel sends and saves nothing.
- **An applied category** reads "Excluding X", with **Stop excluding** and **Close**.
- The page never applies a rule itself. It only sends the decision.

**Saving:** every swipe is saved to `swipes/<id>` as `{verdict, reason, reason_edited, flag_kind, category_decision, at}`.

- `verdict` is `fit | not_fit | unsure`. `category_decision` is `exclude_all | just_this | keep | null`; `keep` means a flagged card was kept as a fit.

**Finish screen:**

- The fit rate per segment, as bars.
- **Exclusions you confirmed**, **Flags you rejected** and **Other accounts you said aren't a fit**, with the reasons.
- `tam_examples_reviewed` is sent on its own, once per distinct set of answers (an undo and re-rate sends again).
- A quiet line says how many rules were added, from `tam/current.standing_rules`.
- One button: **Next: pull your starter list**.

### Step 3: Pull your starter list

**Your TAM** lists `filters` with mode pills, then the final count. **Change filters** goes back to step 1.

- With a `starter_quote`, each filter shows "~$X an account" from `filters[].cost_per_account_usd`, or "Free". A rules row uses `starter_quote.rules_cost_per_account_usd` and the number of `standing_rules` (or `rules_count`). It is hidden when there are no rules.

**Size picker:** 100 / 250 / 500.

- Each tile shows its cost and about how many companies get checked, from `starter_quote.sizes[{rows, est_usd, checked}]`. The header uses `per_account_usd` and the line underneath uses `note`. With no quote, the tiles read "Free".
- A tap sends `tam_pull_starter {rows, est_usd?}` straight away. If spent + estimate would pass the threshold, the approval prompt opens first, and Go ahead sends one `tam_set_budget` with `then`.
- The sizes are disabled and "Pulling N accounts…" shows until `starter.status` is `ready`. A hint follows after 10 seconds if nothing changes.

**When `starter.status` is `ready`** the step shows the list, the workflow builder and the inbound filter. `reference/STEP3-LIST-VIEW.md` has their data and requests.

- **The list:** Company, Why it fits (from `signals`), Size, Location, Founded and Source, with search, segment chips and sortable headers. It shows 25 rows, then **Show all N**. Clicking a row opens its summary, signals and links. Phones keep only Company and Why it fits.
- **Copy CSV** and **Download** (only when `claude.use("downloads")` resolves). CSV escaping guards against formula injection. If copying fails, the page shows the error and a read-only box holding the CSV.
- "This page shows X of Y. The CSV file has them all." when the db holds fewer rows than `starter.count`, and "Claude saved the CSV file to `<csv_path>`."
- **Pull a different size** reopens the size picker.
- **Workflow recipes** come from `tam/current.workflow_recipes`: up to 4 of `{t, steps:[[label, usd_per_account]], text, per?}`. Generic ones show until Claude writes them. `starter.enrichment {rows, est_usd, what, status}`, unless `done`, shows as the first recipe.

## Requests (page → Claude)

Every payload also carries `page:"Build TAM"`, a `reply_with` hint for Claude and `req_at` (ISO time).

| request                                                                            | Example payload (without page/reply_with/req_at)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tam_update_filters`                                                               | `{"request":"tam_update_filters","filters":[{"id":"f-size","field":"size","mode":"include","values":["11-50","51-200","201-500"],"label":"11–500 employees"},…],"changes":["Company size: Include only 11–200 employees → Include only 11–500 employees"]}` Filters are sent without counts or status. `note` is included for custom filters, and `proposed:true` for proposed ones. A new filter's line looks like `"Added Founded: Include only founded 2010 or later"`, with `values:[2010,null]`. A removal looks like `"Removed Category: Exclude Competitors"`. |
| `tam_add_filter`                                                                   | `{"request":"tam_add_filter","description":"Only firms hiring an office manager","filters":[…]}`. There is no `mode`: pick it from the wording.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `tam_change_filters`                                                               | `{"request":"tam_change_filters"}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `tam_looks_right`                                                                  | `{"request":"tam_looks_right","filters":[…],"sample_ratings":[{"name","domain","verdict","reason"}…],"note":"The viewer approved pulling example accounts…"}`                                                                                                                                                                                                                                                                                                                                                                                                         |
| `tam_sample_feedback`                                                              | `{"request":"tam_sample_feedback","ratings":[{"name","domain","segment","verdict","reason"}…]}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `tam_exclude_similar`                                                              | `{"request":"tam_exclude_similar","name":"…","domain":"…","segment":"Software","reason":"They're an agency"}`. Suggest a proposed category; apply nothing.                                                                                                                                                                                                                                                                                                                                                                                                            |
| `tam_correct_assumption`                                                           | `{"request":"tam_correct_assumption","index":0,"assumption":"You sell to firms with 11–200 employees.","text":"We go up to 500 employees."}`                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `tam_flag_decision`                                                                | `{"request":"tam_flag_decision","example_id":"ex25","name":"Keystone Payroll Accountants","domain":"keystonepayrollcpa.example","verdict":"not_fit","reason":"…","reason_edited":false,"flag_kind":"competitor","confidence":"tentative","category_id":"competitors","category_label":"Competitors","category_decision":"exclude_all","keep_domains":["allstateslaw.example"]}`. For `just_this`, `keep_domains` is `[]`.                                                                                                                                             |
| `tam_confirm_category`                                                             | `{"request":"tam_confirm_category","filter_id":"f-staffing","category_id":"staffing","category_label":"Staffing agencies","decision":"exclude_all","keep_domains":["ledgertalent.example"]}`                                                                                                                                                                                                                                                                                                                                                                          |
| `tam_examples_reviewed`                                                            | `{"request":"tam_examples_reviewed","counts":{"fit":18,"not_fit":7,"unsure":0,"total":25},"verdicts":[{"example_id","name","domain","segment","verdict","reason","flagged","flag_kind"}…],"confirmed_exclusions":[{"example_id","name","domain","kind","reason","reason_edited","category_id","category_decision"}…],"rejected_flags":[{"example_id","name","domain","kind","claude_reason","user_note"}…],"category_decisions":[{"category_id":"competitors","decision":"exclude_all","example_id":"ex20"}…]}`                                                       |
| `tam_pull_starter`                                                                 | `{"request":"tam_pull_starter","rows":250}`, plus `"est_usd"` when the quote isn't free.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `tam_build_workflow`, `tam_run_workflow`, `tam_setup_inbound`, `tam_pause_inbound` | See `reference/STEP3-LIST-VIEW.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `tam_set_budget`                                                                   | From a Claude ask: `{"request":"tam_set_budget","threshold_usd":15,"reason":"Find the finance lead at 120 accounts","est_usd":9.6}`. From a click that would pass the threshold: the same, plus the request to run after raising, `"then":{"request":"tam_pull_starter","rows":500,"est_usd":14}`.                                                                                                                                                                                                                                                                    |
| `tam_budget_declined`                                                              | `{"request":"tam_budget_declined","reason":"Find the finance lead at 120 accounts","est_usd":9.6}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `tam_preview_category`, `tam_enrich_starter`                                       | The current screens don't send these. If one arrives: `{"category_id", "example_id"` or `"filter_id"}` asks for `categories[].preview`, with nothing applied; `{"rows","est_usd"}` asks you to run the paid enrichment.                                                                                                                                                                                                                                                                                                                                               |

## db reads and writes

**Reads** (each subscribed once):

- **`tam/current`** (doc). A change in `updated_at` means Claude has recounted.
  - **Core:** `step, furthest_step, company, total, total_status, total_note, assumptions, fields, categories, filters, segments, starter, updated_at`.
  - **`budget`** `{threshold_usd (10 only when missing; 0 is a real limit), spent_usd, log:[{at, what, usd, detail}], ask?:{reason, est_usd, suggested_threshold}}`. `suggested_limit` is also accepted. When no suggestion is given, the page uses the next of 10, 15, 20, 25, 50…. Under a limit below \$10 it uses the new total plus 10%, never a jump to \$10.
  - **`categories[]`** `{id, label, status, description | definition, rule, examples, removes, too_small, preview?}`, with `preview {rule_text, removes, total_after, sample:[{name, domain, industry, why, borderline}]}`.
  - **`crosscheck`** `{source, count, note}`: stored, not displayed.
  - **`estimate`** `{ci95}`, **`estimate_overlap`** `{text, if_a, if_not_a, rows:[{segment, if_a, if_not_a, detail}], note}`.
  - **`edits_through`** (string, ISO time): the `req_at` of the newest page request Claude has applied. While the page is waiting on an edit it sent, it ignores writes whose `edits_through` is older than that edit, so a background write never undoes it.
  - **`sample`** `{for: <updated_at>, rows: [{name, domain, linkedin_url, location, size, industry, founded, segment, logo, summary, summary_source}], note}`, written by `tam.py sample` after each recount as a separate merge.
  - **`starter`** `{status: none | pulling | ready, rows, count, csv_path, spent_usd, enrichment?}`.
  - **Also:** `phase`, `scenarios`, `scenarios_for`, `filter_ideas`, `standing_rules`, `starter_quote`, `workflow_recipes`, `workflow`, `inbound`.
- **`examples`** (collection): cards sorted by `order`, `{name, domain, linkedin_url, location, size, industry, founded, segment, logo, summary, evidence[], flag?}`. `flag.confidence` is `strong | tentative`.
- **`swipes`** (collection).
- **`starter`** (collection): rows sorted by `order`, then name.

**Logos** must be data URIs (`data:image/png|jpeg|webp|gif;base64,…`), because the page's security policy blocks remote images. Anything else shows an initials tile.

**Writes:**

- **`requests/latest`** and **`requests/r-<timestamp>`**, on every request.
- **`swipes/<id>`**, set on a swipe and deleted on Undo, and **`swipes/sample-<domain>`** `{verdict, reason, source:"sample", name, domain, segment, sent, at}`.

The page never writes `tam/*`. Capability rules must therefore let viewers write `requests` and `swipes`. Use the rules in `reference/STEP1.md`: `{"path":"requests","read":"interact","write":"interact"}` and `{"path":"swipes","read":"view","write":"interact"}`. A rule's read level can't be higher than its write level, or the server refuses it.

**Limits to know:**

- The `stage` fallback runs after an `await`, so the app may refuse it as outside the user's click. The saved request is the backstop: on "check my TAM page", read `requests`.
- Clipboard access can be denied inside an artifact frame. The page then shows the CSV text box.

## Live progress

`tam/current.phase = {text, done:[…], todo:[…], finds:[{source, text}], pct, eta}`. Claude sets it while working and sets it to `null` when done.

- `text` is the pulsing line; `done` and `todo` are ticked and pending parts.
- `finds` is a running feed of real discoveries (the last 7 show).
- `pct` is 0–100, by default done ÷ (done + todo). `eta` is short text such as "about 1 min left".
- On step 1 the card hides once `total` is set.

## Instant updates from scenarios

For the clicks users make most often, the page shows the new numbers straight away from counts Claude worked out in advance, then lets Claude's real recount replace them. Scenarios are a nice-to-have: the page renders fully without them, never waits for them, and only looks them up when a click happens.

**Data (Claude writes it).** `tam/current.scenarios`, merged in a _later_ write after the main numbers, with `updated_at` unchanged. `tam.py scenarios` produces it:

```json
"scenarios": {
  "exclude:chains":   {"total": 427931, "total_status": "approximate",
                       "filters": [{"id": "proposed-chains", "count_after": 427931, "w": 66, "status": "approximate"}, …],
                       "segments": [{"name": "Tech", "count": 144360, "status": "measured"}, …]},
  "flip:f-industry":  {…},
  "remove:f-size":    {…}
},
"scenarios_for": "2026-11-05T20:57:51Z"
```

- **Keys:**
  - `exclude:<category_id>` means the proposed category is applied;
  - `flip:<filter_id>` means that filter's Include/Exclude mode is switched;
  - `remove:<filter_id>` means that filter is removed.
- **Fields in each scenario:**
  - `filters` lists every filter left after the change, with `{id, count_after, w, status}`;
  - `segments` is the whole segment list (`rule` is copied from the current segments by name);
  - `total_status` is optional.
- **Where the excluded category's row goes:**
  - for `exclude:` of a category that already has a row (a proposed row), that row turns into an applied Exclude row;
  - if the category has no row yet, put the new row in `filters` with the id Claude will give it.
- **`scenarios_for`** (optional, recommended) is the `updated_at` the scenarios were built for. When it doesn't match `updated_at`, the page ignores the scenarios, so stale ones are never used. Rewrite them after every recount.

**When it applies.** Only for a single change of one of these kinds:

| Click                                                           | Key                     | Condition                   |
| --------------------------------------------------------------- | ----------------------- | --------------------------- |
| **Exclude all** in the category card on a flagged card (step 2) | `exclude:<category_id>` | No **Keep this one** ticked |
| **Confirm** on a proposed row, then **Exclude all**             | `exclude:<category_id>` | No keeps ticked             |
| **Save** after only switching Include/Exclude                   | `flip:<filter_id>`      | Values unchanged            |
| **Remove filter** or **Stop excluding**                         | `remove:<filter_id>`    | –                           |

Anything else keeps the normal path: the numbers grey out with "Waiting for Claude to recount". That covers edited values, ticked keeps, new filters, a click before scenarios arrive, a missing key, a recount already pending, and a second change while an instant one is unconfirmed.

**What the page does on a hit:**

- It updates the big number, each filter's count and bar, and the segments locally. A proposed row becomes an applied Exclude row, and nothing greys out.
- A quiet tag under the number reads "Updated · Claude is confirming".
- It still sends the same request, plus `"instant": true` and `"scenario_key": "<key>"`. Recount anyway, write a new `updated_at` and rewrite `scenarios`.
- **When Claude's real recount arrives** (a newer `updated_at`), it replaces the local state and the tag goes away.
  - If the real numbers differ, they are simply shown. The toast reads "Updated by Claude.", or "Claude confirmed the count." when they match.
  - Writes that keep the same `updated_at` (e.g. `phase`, or the scenarios themselves) don't clear the instant numbers.

**Undo:** while an instant change is still unconfirmed:

- if a change puts the filters back to Claude's last real list (ignoring labels), the page restores Claude's last real numbers at once, for example flipping the same filter back or removing a row that was just added;
- removing the just-applied filter (or the just-flipped one) uses its own `remove:<filter_id>` scenario if one exists;
- otherwise it waits, as in the normal path.

**Known limit:** if the user changes something and then undoes it before Claude answers, Claude gets two requests. Its first recount can briefly show the undone state until its second recount lands.
