# Speed

## Speed: swarm it

**Inline in Codex,** follow "Rough number first" in `reference/CODEX.md` instead of the live updates, prefetching and background work here: the page needs a number before it can show, and nothing runs between replies.

The user should see a page within seconds and never wait on a step that could have run alongside another. So:

- **The first number is on the page within about a minute of the click** (see `reference/STEP1.md`, item 3: a fast pass from the homepage text, then a refine pass). Estimates, logo reads and anchor lookups never block it; they arrive as estimating rows and later rewrites.
- **Page first.** Right after working out the company:
  1. create the page and declare its capabilities (`publish_files`, then `declare_capabilities`);
  2. write a starter `tam/current`: `{"step":1, "total":null, "filters":[], "phase":{"text":"Reading <their-domain>…", "done":[], "todo":["Read your site","Read your customers","Count your market"]}}`;
  3. send the link at once.

  The page shows that progress card live. Update `phase` as each piece lands, and remove it (set it to `null`) when the work is done. This is progress, not data, so it doesn't break the real-data rule.

- **Fan out independent work at the same time.** Use parallel subagents, or background shell jobs (`&` … `wait`), never one after another:

  | Phase               | Run together                                                                                                                                                                           |
  | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Step 1, fast pass   | homepage text (warmed during the button) · `catalog` → broad plan → `page` → **first write** (estimating rows included)                                                                |
  | Step 1, refine pass | `site-logos` + reading the screenshots · `anchors --enrich` · `estimate --apply` · `preview-category --save` for every proposed category → re-run `page` and write again as each lands |
  | Step 2              | `examples` · `badfits` · `preview-category --save` for any category that's new since step 1                                                                                            |
  | Then                | `verify` on examples + bad fits (it already reads 6 pages at a time)                                                                                                                   |
  | Step 3              | the starter pull · the `tam-size` / `tam-spotcheck` play runs that leave the user with the workflows                                                                                   |

- **Prefetch the next step while the user reads.**
  - As soon as step 1 is on the page, start step 2's `examples`, `badfits` and `verify` in the background, against the current plan.
  - When `tam_looks_right` arrives, use the prefetched results if the filters haven't changed since; otherwise re-run only what changed. "Looks right" should feel instant.
  - Likewise, prefetch the free starter rows when step 2 starts.
- **Write to the page as soon as each piece is ready.** Don't wait to write everything at once. For example, write the deck's good examples while `verify` still runs on the flags, then add the flagged cards.
- **Sample accounts on step 1, after every recount.** Once the real numbers are written, run `tam.py sample PLAN --for <updated_at> --enrich` (logos plus homepage text for the one-line summaries; about \$0.007 per row, rows without a logo arrive with `logo_pending` and `fill-logos` merges them later) in the background and merge its `sample` into `tam/current`. The page shows about 6 real companies from the current TAM and dims them while a recount is running. Never hold the numbers back for it.
- **Preload likely clicks, but only after the page is up.** It's a nice-to-have that must never delay the first paint. Once the real numbers are written, run `tam.py scenarios PLAN --from tam-current.json --out F` in the background and merge both `scenarios` and `scenarios_for` into `tam/current` with a second write (the page ignores scenarios whose `scenarios_for` doesn't match `updated_at`). It precomputes the result of excluding each proposed category, flipping each filter and removing each filter, and the page applies those instantly. Until they arrive, clicks use the normal recount. When the request comes in with `instant: true`, still recount for real and write the result: it replaces the page's local numbers.
- **The user's edits always win over background work.** Every page request carries `req_at`. On every write to `tam/current`, set `edits_through` to the `req_at` of the newest request already applied to PLAN, and the page keeps the user's edit on screen until it sees it. When a background job finishes (an `estimate`, logos, anchors), first apply any page requests that arrived meanwhile to PLAN, then merge the job's result into that **current** PLAN (e.g. re-run `estimate --apply` against it, or copy only the new filter across) and re-run `page`. Never write a result computed from an older snapshot of the plan over a newer edit.
- **Recounts after a click** run immediately and alone, so the page answers in about 10–25 seconds. Cancel or ignore a prefetch that the click made stale.
- **Background subagents:** give each one exact output paths and a one-line done condition. Never have two write the same db document.
