<!-- skill-tool-compat: run_javascript -- Historical export alias documented only to interpret existing saved results; new Play examples use native TypeScript. -->

# Deepline Native — Agent Guidance

## Operation Selection

| Goal                                          | Operation                    |
| --------------------------------------------- | ---------------------------- |
| Find contacts at a company                    | `prospector`                 |
| Enrich a single contact                       | `enrich_contact`             |
| Look up phone numbers                         | `enrich_phone`               |
| Enrich a company record                       | `enrich_company`             |
| Detect job changes (preferred)                | `job_change`                 |
| People and LinkedIn profile search            | `search_contact`             |
| Get a company's available job titles for free | `company_titles`             |
| Search companies for free with SQL            | `free_simple_company_search` |

## Provider Positioning

- **`job_change`**: preferred job-change provider — charges only on confirmed moves.
- **`search_contact` (Deepline Native People Search)** finds employee profiles by company or across a filtered company set. Search is free within an eligible workspace’s remaining allowance. Use `deepline describe search_contact` for the workspace’s current rate and allowance. Zero results and validation failures before provider execution are free.
- **`company_titles`**: free. Returns every current job title available for a domain. Use before contact discovery when you want LLM-assisted ICP matching against the real title list rather than guessing keyword filters - then feed matched titles to `search_contact` via `title_lists`. See the ICP title-match pipeline pattern below.
- **`prospector` / `enrich_contact`**: use for company-scoped prospecting and contact enrichment.
- **`enrich_company`**: `$0.098` per call. Use when firmographic data is required and other sources have been exhausted.

## Key Behaviors

### Launcher operations (prospector, enrich_contact, enrich_phone, enrich_company)

- These are async but the executor waits for completion and returns the final payload.
- The result includes `job_id` if you need to re-fetch later via finder operations.
- Finder endpoints (`*_finder`) are available for explicit polling by `job_id`.

### Synchronous operations (job_change, search_contact, company_titles)

- Return results immediately. No job_id, no polling needed.

## Operation-Specific Notes

### company_titles

- Free to call.
- Input: `domain` (recommended) and/or `company_linkedin` handle. At least one is required.
- Returns the whole roster in one call: it takes no page size or page. `page_number` and `page_size` belong to `search_contact`.
- Output: `output.titles` - a flat string array of current job titles at the company (e.g. `["Head of Sales", "VP Engineering", "Software Engineer"]`).
- Returns 404-category error when the company is not in the title database - handle gracefully.
- **Primary use case:** feed `output.titles` to an LLM step with your ICP criteria. The LLM returns the subset of titles that match. Then pass those exact titles as `title_lists` to `search_contact` (the title_lists-capable contact tool), giving you real titles rather than guessed keyword patterns. See the ICP title-match pipeline below.
- Do not use `title_filters` (boolean expressions) on the contact follow-up - use `title_lists` (verbatim roster strings) so the match is tighter. `title_lists` matches the whole title exactly and is case-sensitive, so pass the roster strings unchanged.

```bash
deepline tools execute company_titles --payload '{"domain":"stripe.com"}'
# output.titles: ["Head of Revenue Operations", "VP Sales", "Account Executive", ...]
```

### prospector

- Requires one company identifier (domain, company_name, or linkedin) AND one title filter.
- Keep title filters specific — e.g. `vp sales OR director of sales` not just `sales`.
- Use `title_filters` (ordered array) to cascade: fill C-suite first, then VP, then Director.
- Use `location_countries` not `location_name` when filtering by country — exact names required.
- `verified_only: false` returns catch-all emails in addition to safe-to-send.
- `include_phones: true` runs phone enrichment on all returned contacts (adds cost).

### enrich_contact

- Best input: `linkedin` URL + `domain`.
- Raw tool accepts exactly one identity strategy: `email`, `linkedin`, `full_name + domain`, or `first_name + last_name + domain`.
- Name-only input is not valid. If you know the account domain, prefer `first_name + last_name + domain` over LinkedIn because it anchors the result to that company.
- Do not use for bulk enrichment — run one identity at a time.

### job_change

- Preferred job-change provider. Only charges `$0.196` when status is `moved`.
- Field names match the API exactly: `company_domain`, `professional_email`, `contact_linkedin`, etc.
  Do NOT use `email`, `linkedin`, `domain` — those are wrong field names for this operation.
- Best coverage combo: `company_domain` + `contact_linkedin`.
- Minimum viable: `professional_email` alone.
- When status is `left`, `no_change`, or `unknown` — no charge, person object may be empty.
- Check `output.job_change_status` for the result.

### search_contact

- Workspace-specific included usage, remaining quota, reset time, rate limits, and overage price come from `deepline billing entitlements`; those terms take precedence over the standard prices below.

- Search a known LinkedIn profile, people at one company, or people across companies by HQ country, industry, or headcount. Company-set mode requires `experience_start_date` or `experience_start_date_new_hire` (`YYYY-MM-DD`) and nonempty `title_filters` or `title_lists`. No company domain is required in this mode.
- Example: `{"company_location_countries":["United States"],"title_filters":[{"name":"gtm","filter":"GTM Engineer"}],"experience_start_date":"2020-01-01","page_size":10}`. This finds profiles within that date range; it does not establish the total number of GTM engineers worldwide.
- **Standard pricing: `$0.056` per contact returned (post-deduct, billed on success). Zero returned contacts are free. Deepline `422` schema validation errors, such as `title_lists[0].titles` not being an array, happen before provider execution and should not bill.** A `page_size: 10` call that returns 10 contacts costs `$0.56` — keep `page_size` small (`1-3`) for targeted lookups.
- Synchronous. Returns LinkedIn URLs and profile/title data only. There is no request option to reveal contact data: `professional_email`, `personal_email`, `mobile_phone`, `phone_numbers`, and `email_verified` are present in each person but always empty, and every returned profile still bills. Use `enrich_contact` / `enrich_phone` on the rows you keep.
- Treat returned profiles as candidates to verify. It is good at surfacing plausible current people at a company, but broad title queries can still return adjacent or support roles.
- To enrich selected results, pass the returned `linkedin_url` as `linkedin` to `enrich_contact`. Email enrichment costs `$0.098` when a usable email is returned. Set `include_phones: true` for an additional `$0.35` when phone data is returned: up to `$0.448` for email plus phone. For phone-only enrichment, use `enrich_phone`, billed `$0.35` per distinct returned number. These charges are additional to search. Redacted fields do not guarantee an available channel; this is a separate enrichment lookup, with no reveal-by-person-ID endpoint or search unlock flag in the documented API.
- For a company-specific search, prefer `domain` as the company anchor. Omit it when searching a company set.
- `company_titles` returns the available current title roster at a known company for free. Select relevant titles and pass them in `title_lists`. Verify returned titles and current employment; matching can be loose.
- `free_simple_company_search` offers free SQL company search by industry, location, headcount, founding year, name, or domain. Use its returned domains as company anchors for people search. To discover values in that company corpus, use bounded aggregates such as `SELECT industry, COUNT(*) AS n FROM companies GROUP BY industry ORDER BY n DESC LIMIT 100`. Its industry taxonomy is separate from the `search_contact` filters.
- For other people-search filter values, inspect the `company_employee_ranges` enum in `deepline describe search_contact`. Departments accept `Leadership`, `Engineering`, `Product Management`, `Sales`, `Marketing`, `Customer Success`, `Finance`, `Accounting`, `Legal`, `Human Resources`, `Information Technology`, `Operations`, `Education`, `Other`. Seniorities accept only `Director`, `Manager`, `Senior`, `Entry`, or `Partner` and reject any other value; filter VP, C-level, founder, or owner roles with `title_filters`. Choose `company_industries` from the [supported industry list](https://deepline.com/people-search-industries.txt), such as `Software Development`. Countries use full names such as `United States` or `France`, from the [accepted country list](https://deepline.com/people-search-countries.txt); current names such as `Czechia` are mapped to the accepted spelling. The integration exposes no country autocomplete/facet endpoint. Identify people by `linkedin_url`. Pages can come back shorter than `page_size`, and a small page can come back empty mid-results, because duplicates and bad records are dropped after the page is cut, so a short page does not mean the end. To collect a full list, use `page_size` 25 or more and keep paging, incrementing `page_number`, until a page is empty. Free-company-search industry values are not automatically interchangeable with the people-search list.
- The upstream applies an email-domain blocklist to `domain` and can reject real companies (e.g. `asics.com`, `business.cableone.net` as "disposable email provider"). That returns `DEEPLINE_NATIVE_SEARCH_CONTACT_DOMAIN_REJECTED` (422, no charge); retry the company with `company_name` or `company_linkedin` instead of `domain`.
- `company_name` must be at least 3 characters (upstream limit). For names like "2U", use `domain` or `company_linkedin`.
- Pass `title_filters` as `{name, filter}` objects. A filter matches whole words in the title, ignoring case, with no prefix, wildcard or stemming: `procure` does not match `procurement`, and `*` is not a wildcard (`procur*` does not match `procurement`). Words not separated by `OR` must all appear, in any order, and quotes do not make a phrase (`procurement manager`, `manager procurement` and `"procurement manager"` return the same people). Join alternatives with `OR` to broaden, listing each word form you want (`procurement OR procure OR purchasing`).
- Use `title_lists` for a named list of roster titles. Each title must equal the whole current title exactly, including case (2026-12 live checks, company-set and domain searches): `["Procurement Manager"]` returns people titled exactly "Procurement Manager", not "Senior Procurement Manager", and `["procurement manager"]` or `["Manager Procurement"]` does not match "Procurement Manager". Titles in a list are ORed. A person can also match through another current role, so the returned `title` can differ from every listed title; drop those rows if you need the listed title itself. Legacy string arrays are normalized into a single `title_lists` entry, but raw object form is clearer and more reliable.
- Best live pattern: function-specific leadership queries such as `VP Sales OR Head of Sales OR Director of Sales` or `VP Engineering OR Head of Engineering OR Director of Engineering`.
- Risky pattern: broad executive/founder searches such as `CEO OR Founder OR Co-Founder`, which can return noisy founder-adjacent or regional-entity matches.
- Live API `seniorities` support is narrower than our higher-level plays. Confirmed safe values: `Director`, `Manager`, `Entry`, `Senior`, `Partner`.
- Legacy `seniority`/portable values are normalized on the raw tool path where possible. Unsupported values such as `C-Level` are dropped rather than forwarded upstream.
- Keep `page_size` small for targeted lookups, usually `1-3`.
- Results are at `output.persons` — an array of person objects with `linkedin_url`.
- Inspect the returned `title` and current experience before trusting rank 1. Good queries return strong candidates; weak queries often return either `0 results` or obvious near-misses.

### enrich_company

- Pre-reserves `$0.098` per launch.
- Input: domain is most reliable; linkedin also works.
- Result is nested under `output.company.*` — not top-level.

## Common Patterns

### ICP title-match pipeline (company_titles -> LLM filter -> find qualified titles)

This is the **"find qualified titles"** campaign: the user has a list of companies and an
ICP described in plain English ("marketing ops / RevOps people who buy Salesforce",
"VP/Head of Sales at B2B SaaS"), and wants the real people who hold those roles -
without guessing keyword filters. It is the cheapest correct path because step 1 is
free and step 2 is a single small LLM call per company; you only spend on contacts at
the very end, and only for the tier the user actually needs.

1. `company_titles` - get every current title at the company (free, synchronous)
2. `deeplineagent` - given the title list + ICP criteria, return the matching titles as exact strings
3. `search_contact` with `title_lists` set to those matched titles - find the people

Provider rules from prior live verification (the Play recipe below is not a new live verification):

- **Use `title_lists`, not `title_filters`.** `title_lists` returns holders of each title
  you pass (OR across the list). The matched titles come straight from `company_titles`,
  so they are the company's own verbatim strings and resolve well. Matching is exact and
  case-sensitive on the whole title, so pass the strings unchanged: a lowercased or
  reworded title does not match the original. A person can also match through another current role,
  so drop returned rows whose `title` is not in your list if you need the listed title.
  `title_filters` is boolean whole-word matching (no prefix or wildcard) - only reach for
  it when you did NOT qualify against the real roster and want a broad keyword sweep.
- **`title_lists` is supported by `search_contact`, NOT by `prospector`.** Verified live:
  `prospector` returns `422 unexpected key 'title_lists'` - its schema only accepts
  `title_filter`/`title_filters` and `limit`. (Deepline's prospector parser does not wire
  `title_lists` through.) Use
  `search_contact` for the matched-title step.
- **Raise `page_size` for big title lists.** `search_contact` paginates; the default page
  is small. If you pass many titles, set `page_size` high enough (or page with
  `page_number`) so holders aren't silently truncated.
- **Pass arrays as typed values inside the Play.** Keep the roster and matched
  titles as string arrays, not CSV placeholder substitutions. Verify the returned
  shape before selecting fields; a malformed response is not an empty roster.
  For inspection of historical exports only: `company_titles` was stored at
  `result.data.output.titles`, and `deeplineagent` JSON at `result.object.<field>`.
  The old `run_javascript` aliases were already unwrapped at
  `row.titles.result.data.output.titles` and `row.icp_match.object.matched_titles`.
  Those wrapper paths are not a current Play response contract. The old CSV recipe
  flattened arrays into JSON strings to work around interpolation and sliced the
  matched list to 100; retain the complete roster and matches in new Plays and
  batch requests if the described tool contract requires a limit.

**Play workflow: roster → ICP matching → exact-title contact lookup**

Use a supplied Play when it fits. Otherwise find a maintained workflow with
`deepline plays search "qualified titles"` and inspect it with
`deepline describe <play-ref>`. For custom authoring, confirm the
cached tool hints `company_titles`, `deeplineagent`, and
`deepline_native_search_contact` using `deepline describe <tool-id>`.
Do not substitute IDs based on provider names.

Import `definePlay` from `deepline` and default-export
`definePlay('qualified-titles', async (ctx, input: { csv: string }) => { ... }, options)`
in `qualified-titles.play.ts`. Read `companies.csv` with
`ctx.csv<{ domain: string }>(input.csv, { required: ['domain'] })` and materialize the work with
`ctx.dataset('companies', companies)`. In the row resolver, call
`rowCtx.tools.execute({ id, tool, input, description, staleAfterSeconds: 0 })`
using the context passed as the second argument. Run these steps for each company.

1. **`titles` / `company_titles`**: pass `{ domain: row.domain }` (free).
   Extract the provider's `output.titles` using the described response contract.
   Preserve the roster. A known company-not-found response can produce an explicit
   no-match row; other failures stay visible.
2. **`icp_match` / `deeplineagent`**: use the payload below with the roster in the
   local `titles` array. Preserve both `matched_titles` and `reasoning`. Validate
   that every match is an exact member of the original roster before buying
   contacts; stop the row on a malformed or invented match.
3. **`contacts` / `deepline_native_search_contact`**: only when matches are
   nonempty, pass `{ domain: row.domain, title_lists: [{ name: 'icp', titles:
matchedTitles }], page_size: 50, page_number: 1 }`. Keep `matchedTitles` as a
   real string array. Page with `page_number` until the requested holders are
   retrieved or the authorized scope is reached; report any partial coverage.
   Re-check returned titles against the matched roster before using the contacts.
4. Retain company inputs, roster, matched titles, reasoning, and `output.persons`
   evidence. Materialize a contact dataset with one row per returned person,
   including the source domain and `linkedin_url`, when a flat contact export is
   needed. Return an object of dataset handles from the play function rather than
   an unbounded inline result.

The ICP model input (Play fragment; `titles` is the validated roster from step 1):

```ts
const icpInput = {
  model: 'openai/gpt-5.6-luna',
  prompt: `ICP: roles with budget authority over Salesforce / GTM-systems purchasing - Marketing Ops, Sales Ops, RevOps, GTM/Business Ops, Salesforce admin/architect. Senior IC and above; exclude recruiters, finance, support, and plain AE/SDR reps. From this exact title list return ONLY matching titles as exact strings: ${JSON.stringify(titles)}. Return JSON.`,
  jsonSchema: {
    type: 'object',
    properties: {
      matched_titles: { type: 'array', items: { type: 'string' } },
      reasoning: { type: 'string' },
    },
    required: ['matched_titles', 'reasoning'],
    additionalProperties: false,
  },
};
```

Use declared result getters when available; otherwise inspect the current
`toolResponse.rawV2` contract before accessing provider-specific fields. Do not
guess new response paths from the historical CSV wrappers above.

After authoring and checking the selected contracts:

```bash
deepline plays check qualified-titles.play.ts
deepline plays run --file qualified-titles.play.ts --csv companies.csv --watch
```

For larger or uncertain authorized work, test a representative input before
scaling. A small supplied Play needs no additional pilot or repeated approval.
Inspect the existing run with `deepline runs get <run-id>`, then use its
full-result/export commands to save company evidence and `contact_rows.csv`.
Inspection does not authorize rerunning, paid fallback enrichment, or repair.
For historical `contacts.csv` exports using the old wrapper shape, the existing
`python3 .skills/deepline-gtm/scripts/flatten-search-contact-persons.py contacts.csv
--contacts-col contacts > contact_rows.csv` helper remains a local conversion
option (use the installed skill's copy outside this repo). New Play exports do
not need that legacy wrapper conversion.

**Tiered contact reveal - only buy what the user needs.** Step 3 above is the cheapest
tier. Use the contact channels already authorized by the user; ask only when the
channel choice or additional spend is unspecified. Add only the steps they need:

| Tier          | Tool                                        | Cost / result  | Returns                                          |
| ------------- | ------------------------------------------- | -------------- | ------------------------------------------------ |
| LinkedIn only | `search_contact`                            | cheapest       | name, title, LinkedIn URL (email/phone redacted) |
| + work email  | `enrich_contact` on the kept `linkedin_url` | + email cost   | adds verified email                              |
| + phone       | `enrich_phone` on priority contacts only    | most expensive | adds phone                                       |

Run the email/phone steps only on the rows the user keeps - never blanket-enrich the
full set. (Do not quote raw provider per-credit prices to customers; surface only
Deepline-facing cost tiers.)

**Single-company quick check:**

```bash
# Step 1 - get titles
deepline tools execute company_titles --payload '{"domain":"acme.com"}'

# Step 2 - LLM picks ICP-matching titles from the list (deeplineagent in the Play)

# Step 3 - search_contact with exact matched titles
deepline tools execute deepline_native_search_contact --payload '{
  "domain": "acme.com",
  "title_lists": [{"name":"icp","titles":["Head of Revenue Operations","VP Sales"]}],
  "page_size": 10
}'
```

### Prospect + Enrich flow

1. `prospector` — find contacts at target companies with title filters
2. `enrich_contact` — get verified email for specific LinkedIn URLs found
3. (Optional) `enrich_phone` — get phone for priority contacts

### Job change signal flow (on CRM contacts)

1. `job_change` with `company_domain` + `professional_email`
2. If `job_change_status === "moved"`: use `person.company_domain` and `person.linkedin_url` to target at new company
3. If `job_change_status === "left"` or `"no_change"`: no action needed, no charge

### LinkedIn lookup fallback flow

1. Use `search_contact` with domain + title_filters for company-scoped candidates.
2. Inspect the returned profiles and keep matches for the requested company and role.
3. Follow up with `enrich_contact` on the returned `linkedin_url` to get email.

### CLI quick checks

```bash
deepline describe deepline_native_job_change
deepline run deepline_native_job_change --input '{"company_domain":"stripe.com","professional_email":"jane@stripe.com"}'
deepline run deepline_native_search_contact --input '{"domain":"stripe.com","title_filters":[{"name":"eng","filter":"VP Engineering OR Head of Engineering"}],"page_size":5}'
deepline run deepline_native_search_contact --input '{"domain":"hubspot.com","title_filters":[{"name":"sales-leadership","filter":"VP Sales OR Head of Sales OR Director of Sales"}],"page_size":3}'
deepline run deepline_native_search_contact --input '{"domain":"openai.com","title_filters":[{"name":"eng-leadership","filter":"VP Engineering OR Head of Engineering OR Director of Engineering"}],"page_size":3}'
deepline run deepline_native_enrich_company --input '{"domain":"stripe.com"}'
```

### CSV job-change Play

Use a supplied Play when it already fits the task. When selecting or authoring one,
discover with `deepline plays search "job change"` and confirm the selected
contract with `deepline describe <play-ref>`. Tool IDs below are
starting hints: confirm them with `deepline describe <tool-id>`;
do not infer renamed IDs from provider names.

For a custom CSV workflow, save this as `job-change.play.ts`. It keeps the original
`domain` and `email` columns and adds the provider result without renaming the
operation's required payload fields.

```ts
import { definePlay } from 'deepline';

export default definePlay(
  'job-change',
  async (ctx, input: { csv: string }) => {
    const contacts = await ctx.csv<{ domain: string; email: string }>(
      input.csv,
      {
        required: ['domain', 'email'],
      },
    );
    const rows = await ctx
      .dataset('contacts', contacts)
      .withColumn('job_change', (row, rowCtx) =>
        rowCtx.tools.execute({
          id: 'job_change',
          tool: 'deepline_native_job_change',
          input: { company_domain: row.domain, professional_email: row.email },
          description: 'Check whether this contact changed employers.',
          staleAfterSeconds: 0,
        }),
      )
      .run({});
    return { rows };
  },
  { description: 'Check contacts for employer changes.' },
);
```

```bash
deepline plays check job-change.play.ts
deepline run job-change.play.ts --input '{"csv":"contacts.csv"}'
```

Run only within the requested scope. For larger or uncertain authorized batches,
use a small representative input before scaling; a small supplied Play does not
need an extra pilot or repeated approval. Inspect the existing run with
`deepline runs get <run-id>` and follow its full-result/export commands to
save the rows (for example, to `contacts.csv.out.csv`). Inspection is read-only:
do not rerun, add paid enrichment, or repair the workflow just to retrieve results.

## Anti-Patterns to Avoid

- Do not assume `search_contact` is included: check `deepline billing entitlements` for any workspace-specific allowance and overage rate before estimating cost.
- Do not assume portable play-style seniorities like `C-Level` are valid on the raw `search_contact` tool.
- Do not use broad founder/CEO filters when you really want a functional leader at a company; they can produce noisy candidate sets.
- Do not use `email`/`linkedin`/`domain` field names for `job_change` — use the correct API names (`professional_email`, `contact_linkedin`, `company_domain`).
- Do not use `search_contact` expecting email or phone — those are always redacted.
- Do not loop finder endpoints more than 20 times — jobs that don't complete in ~5 minutes have failed.
- Do not run `prospector` without a title filter — results will be unbounded.
- Do not read `enrich_company` result at top level — data is nested under `output.company.*`.
- Do not pass `company_titles` output into `title_filters` (boolean keyword expressions) - use `title_lists` (exact string arrays) on `search_contact` so the match uses the actual titles returned, not keywords derived from them (matching is exact and case-sensitive, so pass the strings unchanged). Note `prospector` does not accept `title_lists`; use `search_contact` for the matched-title step.
