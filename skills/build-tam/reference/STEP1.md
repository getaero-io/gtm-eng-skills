# Step 1: size the TAM

## 1. Understand the company and size the TAM

1. **Work out whose TAM this is. Don't ask.** It's the user's own company unless they name another one. Infer it, in this order:
   1. the company they named in this chat;
   2. the domain of their signed-in account email (skip free mail like gmail.com or outlook.com);
   3. their Deepline workspace name (`deepline auth status --json`);
   4. the project's own files.

   Only ask in prose if none of these gives a company. Never invent a stand-in company.

2. **Start with the button.** The very first thing the user sees is one short line plus one button question (AskUserQuestion, or the wrap-up box's buttons where the app has them): "Size the TAM for **<their-domain>**?" with [Size my TAM] as the primary button and [Different company] second. Start warming the free work in the background while it waits: read the site, screenshot the logos, catalog. When they click, go straight on. If their first message already said to go (e.g. "size my TAM for X"), skip the button.
3. **First number within about 1 minute of the click, and never more than 2.5. This is a hard rule.** Do it in two passes (inline in Codex, two replies: see "Rough number first" in `reference/CODEX.md`):
   - **Fast pass (critical path, aim for under 60s):** open the page; read the homepage text only (`contextdev` markdown, already warmed while the button waited); write a broad plan from the site's own words (location, the industries and size bands its copy and pricing point to, an obvious founded or keyword filter); run `page` and write the **broad number** to the page at once. Any trait that needs a sample (e.g. venture-backed) goes in **as an estimating row** (`status:"estimating"`) in that same first write, never as a reason to hold the number back. Don't wait for screenshots, logo lookups, `anchors --enrich` or any `estimate` before the first write.
   - **Refine pass (after the first number shows):** run `site-logos` and read the screenshots, run `anchors --enrich`, and run the `estimate`, one paid command at a time (a second one waits for the first). Free work can run alongside. As each lands, tighten the filters, re-run `page`, and write again. The quiet progress line under the number says what's still running ("Estimating how many are venture-backed…").
   - Never let the user look at a progress card for more than about a minute.
     Then, in parallel: **read the seller's website.** Pull its pricing, its FAQ (especially "who is this not for"), its comparison pages, and **every company it names**: logo strips ("Teams like these", "Trusted by"), case studies and testimonials.
4. **Anchor the ICP on the companies and people the site shows.** They are the best evidence of who the seller targets.
   - **Show what you find while you find it.** Until the first number lands, merge each real discovery into `tam/current.phase.finds` as `{source, text}`, one short line each: "Homepage: office coffee subscription for teams", "Customers: Resend, Pinecone, Brex…", "FAQ: not a fit without a shared office", "Funding: 5 of 6 customer teams are venture-backed". Also update `phase.done`/`todo` (the page draws a progress bar from them, or from `phase.pct`) and `phase.eta` ("about 1 min left"). Write each find as soon as you have it, never a batch at the end, and never invent one. The card hides itself once step 1's first number appears.
   - **Find the companies, even when the logos are only images.**
     - Run `tam.py site-logos --url <homepage> --out DIR`. It lists candidates from image alt text, file names, SVG titles and links, and saves full-page screenshots.
     - **Read each screenshot yourself** with the Read tool, and name every logo you can see. Text-less logos are common.
     - Combine both lists, and note for each company whether it was "seen in screenshot" or found in the image data.
   - **Find the people:** the roles, titles and teams the copy speaks to. They become segments and assumptions.
   - **Resolve names to domains.** For brands you know, pass their real domains with `--domains`. Logo names alone can resolve wrongly (e.g. "Cursor" → a small cursor.co, when the real company is cursor.com, filed as Anysphere), so a name marked "check" stays out until you confirm its domain. `--names` resolves the rest.
   - **Location comes from what the site says** (e.g. "anywhere in the US"), not from where the logo companies are based. A cluster like "5 of 6 in California" is at most an optional, narrower guess, shown under assumptions.
   - Run `tam.py anchors --domains <companies> --plan PLAN --enrich`. It looks them up, summarises what they share (industry, size bands, location, founded year, funding), and suggests filters with evidence like "5 of 6 showcased teams: computer software".
   - Use specific industry labels, never a vague bucket like "office-based industries".
   - Never start from the example plans' filters: they belong to other sellers.
   - If the site names no companies, say so, and fall back to its own words (pricing tiers, "built for…") and its competitors' customers.
5. **Write the plan.**
   - **Every applied filter carries `evidence`**, one or two plain sentences (COPY.md) that the page shows as its "Why" line, e.g. "Your FAQ: we ship anywhere in the US." Not only guessed ones: a row without evidence looks unexplained. Also set `inferred`.
   - `assumptions[]` are short sentences with evidence.
   - **Suggested exclusions come from inside the TAM, never from a generic list.** Don't put any categories in the fast pass. In the refine pass:
     1. Run `tam.py misfit-scan PLAN --seller "<one line: what they sell, to whom>" --n 200`. It samples the current TAM and groups the companies that don't look like buyers by what they are (about \$0.01).
     2. For each group that shows up meaningfully, write one category:
        - `label`: a plain name for **what the companies are**, e.g. "Staffing agencies & recruiters", "Coworking spaces", "Freelancer marketplaces". Never an internal kind ("Not a buyer", "Wrong type", "Other") and never two kinds of company in one group.
        - `definition`: one sentence on why they don't buy.
        - a rule (name keywords or industries) built from the group's real examples.
     3. Run `preview-category --save` on each. It stores `examples` (real companies from the TAM) and `removes`, the one number that shows everywhere.
     4. Drop any `too_small` group, and any whose examples you'd keep. Show at most 3, biggest first. Every one starts `status: "proposed"`, as its own row (one category per filter row).
     - `kind` (competitor, chain, not_buyer…) stays internal for step 2 flags. It is never a label.
6. **Find competitors only if the user asked:** run `competitors` (paid, about \$0.007, widened with free Hunter lookalikes) into `lookalike_domains`. A competitor found by two sources counts as a second signal in `badfits`.
7. **Count and build the page data:**
   - `counts` and `page`;
   - `crosscheck`: a silent sanity check for you only; the page doesn't show it. If it disagrees with the total by more than 2×, find out why before showing the number. Set `plan.crosscheck.discolike.category` first.
8. **The page** (you created it early; if not, do it now):
   1. Run `publish_files` with the copied template as `index.html`, title "Size your TAM", icon "chart".
   2. Run `declare_capabilities`, which must come **after** the first publish:
      ```json
      {
        "db": {
          "rules": [
            { "path": "tam", "read": "view", "write": "admin" },
            { "path": "examples", "read": "view", "write": "admin" },
            { "path": "starter", "read": "view", "write": "admin" },
            { "path": "requests", "read": "interact", "write": "interact" },
            { "path": "swipes", "read": "view", "write": "interact" }
          ]
        },
        "room": {},
        "downloads": true
      }
      ```
      `downloads` lets the step 3 table save the list as a file. On a page published earlier without it, declare first, then republish.
   3. Run `page --out tam-current.json` (with `--crosscheck` and the budget flags) and write that file to `tam/current` with `db_write_files`. The document is about 20 KB, so don't paste it by hand. Set `updated_at` to the real time: `date -u +%Y-%m-%dT%H:%M:%SZ`.
   4. **Partial updates are merges, never sets.** Writing only `phase`, `sample`, `scenarios`, `edits_through` or a category? Use a merge write, so nothing else on the page is wiped. A full replace of `tam/current` is only for a fresh `page` output after a recount. `page` doesn't write everything the page has, so first copy these from the current document into the new one where they exist: `step` and `furthest_step` (never lower), `standing_rules`, `starter`, `starter_quote` (re-quote it if the filters changed), `filter_ideas`, `workflow_recipes`, `workflow`, `inbound`, `edits_through`, and every filter row still marked `status: "estimating"`. Then re-run `sample` and `scenarios` for the new `updated_at`.
   5. Claude artifact only: tell the user that each click arrives after they press Send in the Claude app's confirmation dialog.
9. **Chat:** one or two lines, with the link. "Open it beside this chat. Edit any filter and it comes back to me." Inline in Codex, there is no link: end the reply as `reference/CODEX.md` says.

## Step 1 requests

| Request                                                           | What you do                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tam_update_filters`                                              | Save the payload and run `apply-update PLAN payload.json --out PLAN` (it keeps your labels), then run `page` and write it. Reply with one line naming the change and the new total.                                                                                                                                                                                                                             |
| `tam_add_filter`                                                  | Turn the description into a filter using the field table in `reference/COMMANDS.md`. If it can't be measured for free, say so and offer what can. Recount.                                                                                                                                                                                                                                                      |
| Writing sample or card summaries                                  | One plain line from `homepage_text` on what the company does. If the text is about something other than the company named (a redirect, a broker, a parked page), drop the row; don't summarize it.                                                                                                                                                                                                              |
| After applying a filter that changes who's in the TAM             | If the filter pulls the TAM away from the anchors (e.g. "20+ Google reviews" turning a software TAM into storefronts and lenders), say so in one line and offer to drop or re-scope it.                                                                                                                                                                                                                         |
| Sample or card rows with `homepage_text` but no `summary`         | Write the one-line summary yourself before writing the rows to the page. Never leave a row without one when its homepage was read.                                                                                                                                                                                                                                                                              |
| `tam_exclude_similar`                                             | The user marked a sample account not a fit and clicked **Exclude similar**. From that account and their reason, define a bad-fit category with a written `definition` and matching rules, run `preview-category --save`, and add it as a proposed Exclude row (one click to confirm). Reply in one line, e.g. "Suggested: exclude law firms (about 1,200). Confirm it on the page."                             |
| (page) `filter_ideas`                                             | With every write of `tam/current`, include 3–5 `filter_ideas`: short things this user might say next, specific to their TAM and site, e.g. "Only companies with a free trial", "Leave out agencies", "Teams that are hiring in the US". Never a field they already filter on, and never generic. They fill the Add a filter box in one click.                                                                   |
| `tam_sample_feedback`                                             | A batch of step 1 sample ratings, `ratings:[{name, domain, segment, verdict, reason}]` (`tam_looks_right` may also carry unsent ones as `sample_ratings`). Append them to `plan.sample_feedback`, say in one line what they suggest, and offer a filter change only if the reasons point to one. Recount only if a filter changes.                                                                              |
| A refined filter that's expensive to measure (e.g. "20+ reviews") | Don't quote the full run. Run `tam.py estimate PLAN --check <spec>` on a stratified sample (about 100 per segment, including companies without a website), then apply it as an approximate Include-only filter row (`estimate --apply --pool 24`, which keeps passing accounts so step 2 is instant), with the range in its note and each segment scaled by its own share. Offer the full run only if they ask. |
| `tam_correct_assumption`                                          | Fix the assumption and any filter it drove. Recount.                                                                                                                                                                                                                                                                                                                                                            |
