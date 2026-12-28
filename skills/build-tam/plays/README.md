# Build TAM plays

Two Deepline workflows (plays) the user keeps after a Build TAM session: one sizes the TAM, the other spot-checks it with real accounts or pulls a starter list. Both read the same plan JSON as `scripts/tam.py` (see `scripts/examples/*.json`). Each runs as a local file and needs no publishing.

| File                    | What it is                                                                                                                                                                                                                             |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tam-size.play.ts`      | Step 1: funnel, segment and category counts, and the `tam/current` document. \$0.                                                                                                                                                      |
| `tam-spotcheck.play.ts` | Step 2, `mode: "examples"`: a deck of about 25 real accounts with likely bad fits flagged. Step 3, `mode: "starter"`: N companies of the final TAM as a CSV. \$0, plus the checks of any estimated filter and optional homepage reads. |
| `tam-core.ts`           | The engine both plays import: a TypeScript port of `scripts/tam.py` (compile, counts, catalog, examples, badfits, starter, verify). It is pure and makes no Deepline calls itself.                                                     |

## Run them

Run every command from the skill folder (the one that holds `plays/` and `scripts/`). Inputs are JSON. `--input-file` takes a file, `--input '{…}'` takes inline JSON.

### Size the TAM (\$0)

```bash
# The plan alone. The whole input is read as the plan.
deepline run ./plays/tam-size.play.ts --input-file scripts/examples/office-coffee.json --json-out tam-size.json --max-usd 0.01

# With options. The plan goes under "plan".
python3 -c 'import json;print(json.dumps({"plan":json.load(open("scripts/examples/office-coffee.json")),"catalog":True,"crosscheck":True}))' > size-in.json
deepline run ./plays/tam-size.play.ts --input-file size-in.json --json-out tam-size.json --max-usd 0.01
```

**Input:** either a plan, or `{plan, catalog?, crosscheck?, budget?, spent_usd?, threshold_usd?, include_sql?}`.

- `catalog: true` adds `tam_current.fields`, the picker options with real counts. That's 4 free queries, plus 1 when a selected industry is outside the top list (every selected value gets a count).
- `crosscheck: true` adds a free `discolike_count` sanity check (stored, not shown on the page) as `tam_current.crosscheck {source: "DiscoLike", count, note}`, recomputed on every run. It only runs when `plan.crosscheck.discolike.category` is set (country and size are derived from the filters when absent); otherwise `tam_current.notes` says it was skipped. The play aborts if the call is billed.
- `budget` (a budget object or a previous `tam/current`), `spent_usd`, `threshold_usd` add `tam_current.budget {threshold_usd, spent_usd, log, ask?}`.
- `tam_current` is ready to write as-is: it has `company {name, domain}`, `data_note`, `notes`, and one "Proposed, not applied yet" funnel row per proposed category (`status: "proposed"`, `count_after: null`, `would_remove`), unless the plan sets `show_proposed_in_funnel: false`.
- `include_sql: true` returns the generated SQL, for debugging only. The page never shows SQL.

**Output:** the same keys as `python3 -I scripts/tam.py counts PLAN`.

- The keys are `filters[]` (each with `count_after`, `w`, `status` and `note`), `segments[]` (including "Other"), `total`, `total_status`, `total_note`, `segments_note`, `categories[]` (`count` in the market and `count_left_in_tam`), `broad_total`, `tam_rows`, `status`, `note` and `data_note`.
- It also returns:
  - `tam_current`, the `page` document, ready to `db_write` to `tam/current`;
  - `explain` lines;
  - `proposed` ("Proposed, not applied yet: …");
  - `crosscheck`;
  - `cost_usd`.

### Spot-check: example deck (free, about \$0.01 with `verify`)

```bash
python3 -c 'import json;print(json.dumps({"plan":json.load(open("scripts/examples/office-coffee.json")),"mode":"examples","verify":True,"spent_usd":0}))' > ex-in.json
deepline run ./plays/tam-spotcheck.play.ts --input-file ex-in.json --json-out deck.json --max-usd 1
```

**Input:** `{plan, mode?: "examples" | "starter" | "starter_quote" (default "examples"), deck_size? (25), per?, badfits_per? (3), seed?, verify?, reader? ("contextdev"), fallback_reader? ("deepseek" | "none"), verify_scope? ("deck" | "all"), judge? ("llm" | "keywords", default "llm"), enrich?, checks? ({check_id: spec}), spent_usd? (0), threshold_usd? (10)}`.

- **Standing rules.** Confirmed categories with a `definition` (and `site_keywords`) are checked against every homepage the play reads, in both modes: `match` auto-excludes (starter: returned in `excluded_by_standing_rules`, not in the dataset), `maybe` is a tentative flag for Claude to review. The default judge adds one `ai_evaluate` call per account (about \$0.0001) and also checks each flag against the homepage (`flag__check`); `judge: "keywords"` is the free fallback. See ENGINE.md "Standing category rules".
- **Card enrichment** (`enrich: true`, examples mode): `logo_source`, `homepage_text` and, when you pass `judge: "llm"` explicitly, a one-line `summary` per deck card (about \$0.009 a card). The play leaves `logo` null (it can't convert images to the page's data: URIs) and doesn't replace failed cards; `tam.py examples --enrich` does both. See ENGINE.md "Card enrichment".
- **Estimated filters.** With an `estimated` filter in the plan, `examples` draws only from the estimate's sampled accounts that passed; `starter` checks each drawn account with the filter's check (pass the spec in `checks[check_id]`, e.g. the contents of `scripts/checks/google-reviews-20.json`) and keeps only passes. See ENGINE.md "Estimated filters".

**Output:**

- `deck[]`: about 25 cards in the page's `examples/<id>` shape, with `order`.
  - Accounts the user rated a fit (`plan.sample_feedback`, `plan.swipes`) are never flagged: `verify` gives them `rated_fit`, `badfits` lists them under `rated_fit`, and `examples` marks them `user_rated_fit`.
  - About 18 are random accounts inside the final TAM. They're spread across segments plus "Other" and across cities, and every one has a website of its own.
  - About 7 are likely bad fits still in the TAM. The play varies their source and puts strong flags first.
  - One solid fit comes first, then a flagged card about every second card, and never more than 3 unflagged in a row while flags last.
  - Each flag is `{kind, label, reason, evidence[{signal,text,source}], confidence: strong|tentative, tentative_because, category_id, category_question}`.
- `examples` and `badfits`: the full candidate lists, with the same semantics as `tam.py examples` and `tam.py badfits`.
  - Every candidate is searched in the final TAM (with estimated filters: among the accounts that passed them all).
  - Kept domains never match. Proposed categories are searched but never applied.
  - A lone name keyword is always `tentative`.
- `deck_counts`, `verify` (a quote, counts and spend), and `cost_usd`.

### Starter list (free without estimated filters)

```bash
python3 -c 'import json;print(json.dumps({"plan":json.load(open("scripts/examples/office-coffee.json")),"mode":"starter","rows":500}))' > st-in.json
deepline run ./plays/tam-spotcheck.play.ts --input-file st-in.json --csv-out starter=starter.csv --json-out starter.json --max-usd 0.01
```

(`starter` is the output's only list, so a bare `--csv-out starter.csv` picks it too.)

- The play returns the first N companies of the final TAM that have a website, largest size band first, then by domain. That's the same SQL and the same rows as `tam.py starter`.
- The CSV columns are `company_name, domain, linkedin_url, industry, location, size_band, year_founded, segment, row_key`. `row_key` is the domain, plus `#2`… on the rare repeat.
- **With an estimated filter in the plan,** pass its check spec in `checks[check_id]`. Accounts already found (step 2 fits, accounts that passed while estimating) come first for free. The rest are checked cheapest first, only passes are kept, and the CSV gains a `check` column. The play makes one draw, so the list can come back short: `tam.py starter` pulls in rounds, saves the CSV after each one, and can use the cheaper search route, so prefer it for these lists.
- **`mode: "starter_quote"`** is free and makes no calls: it prices 100 / 250 / 500 rows. Pass `checks`, and optionally `confirmed_fits` (domains).
- A check that requires a domain skips rows whose website is only a page on a shared host (`linktr.ee/x`, `x.wixsite.com`): they fail at no cost.
- With `"verify": true`, each row's homepage is read and the CSV gains `homepage_title, verify_verdict, flag, flag_reason, flag_confidence, standing_rule_review`. It costs about \$0.001 a row, so 500 rows is about \$0.50.

## Cost

| Step                                                                  | Price                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tam-size` (any options)                                              | **\$0**: `free_simple_company_search` and `discolike_count` are free. Every receipt is checked, and a billed free call aborts the run.                                                                                                                                                                                                                                                                       |
| `tam-spotcheck` without `verify`, `enrich` or estimated-filter checks | **\$0**                                                                                                                                                                                                                                                                                                                                                                                                      |
| `mode: "starter"` with an estimated filter                            | The check's `price_per_row_usd` × the accounts checked. `mode: "starter_quote"` prices it.                                                                                                                                                                                                                                                                                                                   |
| `verify: true`                                                        | **About \$0.001 per homepage** with `contextdev_get_web_scrape_markdown`, the default. It's \$0 when the site doesn't load, and the worst case is \$0.008. `deepseek` is \$0.0011 per page. `exa` is \$0.002 per page. Accounts with no website of their own are skipped. When the first reader returns no readable text, the fallback reader (deepseek) tries once; it costs \$0 when it finds nothing too. |
| Sandbox compute (any play run)                                        | Each run uses play sandbox minutes from the plan's monthly allowance: 300 minutes included, then \$4 per hour. `tam-size` takes about 15 s. A 25-card deck with `verify` takes about 3 minutes.                                                                                                                                                                                                              |

**No per-step approval.** A paid step just runs unless the whole run would pass the threshold. The threshold is \$10 by default (`threshold_usd`), and `spent_usd` is what the session has already spent. Over the threshold, the play returns `{needs_approval: true, quote, reason, suggested_threshold}` and reads nothing, so Claude can ask once. While it reads, the play reserves the worst case per call and stops before any read that could pass the threshold. Pass Deepline's own hard stop as well: `--max-usd <threshold − spent>`. Note that `--max-usd 0` is rejected, so use `0.01` for free runs.

## Save or share on Deepline (needs the user's go-ahead)

- **Running a local file registers a personal draft** on the user's Deepline dashboard (Plays → `tam-size`, `tam-spotcheck`). It isn't live, and the team can't see it.
- **To update that draft without running:** `deepline plays save ./plays/tam-size.play.ts`.
- **To make it live and move it to "Shared with team":** `deepline plays publish ./plays/tam-size.play.ts` (add `--dry-run` first). This changes the team's workspace, so only do it after the user says yes. Afterwards it runs by name: `deepline run tam-size --input-file plan.json`.
- **To remove a draft:** `deepline plays delete <name>` moves it to Trash, and `deepline plays restore <name>` brings it back.

## Check

```bash
deepline plays check ./plays/tam-size.play.ts
deepline plays check ./plays/tam-spotcheck.play.ts
```

## Limitations

- **The data is the free company table.**
  - It's one snapshot (2026-10-27).
  - Headcount is a band, and 1–10 also holds unknown sizes.
  - Industry is the old LinkedIn labels, blank for about 20% of US companies.
  - `year_founded` is 37% filled.
  - There's no funding, revenue, tech stack or remote/office field.
  - Counts are distinct companies, labelled _measured in the free database_, not exact.
- **Keyword categories and hunts are approximate.** Whole-word matching misses run-together names ("Dopayroll"). Every flag is a guess for the user to confirm.
- **Deck composition is the play's own choice:** about 18 good and 7 flagged, interleaved. `tam.py` leaves that pick to Claude. The full `examples` and `badfits` lists are returned so Claude can re-pick. Flagged cards have `segment: null`, as in `tam.py badfits`.
- **Homepage reads are heuristics.**
  - JS-only sites can come back empty (`unreadable`), and the deepseek fallback rarely recovers them. A fallback's own error (e.g. its timeout) is never taken as evidence about the site.
  - Only a hostname that doesn't resolve counts as `site_dead`. A reader timeout or refusal is `unreadable`, which says nothing about the business.
  - Parked-domain pages that aren't in the placeholder list can raise a weak `new_flag` from footer text.
  - Every homepage-only flag stays `tentative`.
- **No `estimate`, `preview-category`, `competitors` or `lookalikes` in the plays.** Use `tam.py` for those. Their output (`lookalike_domains`, `categories[].preview`) goes into the plan, and the plays then use it.
- **Sampling is random per run.** Pass `seed` for a repeatable deck.
- **`--dry-run` on a local play prints no price.** The prices above come from `deepline describe` and typical runs.
