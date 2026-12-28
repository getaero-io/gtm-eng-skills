# Deepline capabilities this skill uses

What the free company table, the count tools, the paid tools and plays can and can't do. Prices come from `deepline describe <tool>`; check them there (or with `--dry-run`) before quoting an amount.

## 1. Plays: how a user owns a reusable workflow

- **Play files.** A workflow is one TypeScript file (`.workflow.ts` or `.play.ts`), and it can import local modules with relative paths. Running a local file does not make it live.
- **Subcommands of `deepline plays`:** `check`, `save` (draft, not live; has `--dry-run`), `publish` / `set-live` (has `--dry-run`, which runs check), `get --source --out`, `pull`, `cost <play>`, `list`, `versions`, `copy`, `delete` (soft, to Trash) / `restore`, `deploy <dir>`, `share`, `triggers`, `settings`.
- **Use `defineWorkflow` from `'deepline'`.** `definePlay` is deprecated, though `describe` output may still show it.
- **Inputs.** The handler's second parameter type _is_ the input contract. Pass inputs with `--input '{…}'` or `--input-file file.json`. Any JSON object works. Take structured filters, never a raw SQL string, and build quote-escaped SQL inside the play.
- **Outputs.**
  - The returned object is the result: `--json-out file.json` saves it.
  - A `ctx.dataset('name', rows).run({key})` becomes a row dataset, and `--csv-out file.csv` writes it.
  - `deepline runs export <run-id> --dataset <name> --out <file.csv>` exports it again later.
- **A diagram is required for a clean check.** Add a `/** @mermaid flowchart */` block plus `// @mermaid-node <id> in:"…" out:"…"` on the statement _after_ `ctx.tools.execute`. Without `in:`, `plays check` reports a diagram **error**. Opt out with `/** @mermaid off: <why> */`.
- **Dry run and cost estimate:**
  - `deepline run <tool> --dry-run` prints the exact price, e.g. `discolike_count`: `Price: Free`.
  - `deepline run prebuilt/company-search --dry-run` prints an observed price per result ("not a quote").
  - For a **local play file**, `--dry-run` prints _no price_, only `"creditSpending": "tool_calls_may_spend"`.
  - `deepline plays cost <saved-or-prebuilt>` gives observed estimates.
- **Spending cap:** `--max-usd <dollars>` stops a play run that would spend more; parallel calls in flight can end it somewhat over. Deepline rejects `--max-usd 0`, so use `--max-usd 0.01` on free plays and `--max-usd <threshold − spent>` on paid ones. It only applies to play runs, not to `deepline run <tool>`.
- **Compute.** A play run uses sandbox minutes from the plan's monthly allowance: 300 minutes included, then \$4.00 per hour (`deepline billing compute` shows what's used). Calling a tool directly uses none. A play adds about 10 s of bundling and start-up; a direct tool call takes 2–6 s.
- **Balance:** `deepline billing balance`. **Per-call charges:** `deepline billing usage`.

**A local run shows on the dashboard, as a personal draft.** `deepline run ./x.play.ts` registers the play in the workspace as an unpublished draft (`[owned, editable, draft-dirty]` in `deepline plays list`). Tell the user that.

- `deepline plays save <file>` updates the draft.
- `deepline plays publish <file>` makes it live and moves it into "Shared with team". That changes the workspace, so ask first.
- `deepline plays delete <name>` moves it to Trash; `deepline plays restore <name>` brings it back.

### Minimal play

```ts
/** @mermaid
 * flowchart TD
 *   count(["Free company database · count"]) --> out["Return the count"]
 */
import { defineWorkflow } from 'deepline';

type Input = { domain?: string };

export default defineWorkflow(
  'tam-ping',
  async (ctx, input: Input) => {
    const domain = (input?.domain ?? 'deepline.com')
      .replace(/[^a-z0-9.-]/gi, '')
      .toLowerCase();
    const result = await ctx.tools.execute({
      staleAfterSeconds: 0,
      id: 'count',
      tool: 'free_simple_company_search',
      input: {
        sql: `SELECT COUNT(*) AS n FROM companies WHERE normalized_domain = '${domain}'`,
      },
      description: 'Count rows for one domain in the free company database.',
    });
    // @mermaid-node count in:"domain" out:"rows"
    const rows = result.fields.rows.values;
    // @mermaid-node out in:"rows" out:"$output" show:"domain,rows"
    return { domain, rows };
  },
  { description: 'Counts rows for one domain in the free company database.' },
);
```

Run it with `deepline run ./tam-ping.play.ts --input '{"domain":"deepline.com"}' --json-out ./out.json --max-usd 0.01`. The result is `{ "domain": "deepline.com", "rows": [ { "n": 1 } ] }`.

For a CSV, wrap the rows in `ctx.dataset('companies', found).run({ key: r => String(r.normalized_domain) })`, return `{ companies }`, and pass `--csv-out`.

---

## 2. The free company table (`free_simple_company_search`, \$0)

The table is `companies`, a Snowflake SQL dialect (`SPLIT_PART`, `QUALIFY`, `COUNT_IF`, `REGEXP_LIKE` and `ARRAY_SIZE(SPLIT())` all work). It is read-only. `LIMIT` is ≤100000, and the default is 1000. A query stops at about 30 s, and the table takes 5 requests a second.

### Size and freshness

- 37.2M rows, 24.7M with a domain (66.3%), 24.0M distinct domains.
- Filled: `linkedin_url` 100%, size 100%, `location` 90.1%, `industry` 82.6%, `year_founded` 37.2%.
- One snapshot: `updated_at` is 2026-10-27 for every row.
- **Rows are not unique per domain. Count `DISTINCT normalized_domain` (or dedupe with `QUALIFY`), never `COUNT(*)`.**
- **`domain` and `normalized_domain` are always filled together.** About a third of rows have neither, so they can't be emailed or deduped against a CRM by domain.

### `employee_count` bands (exactly 8 values, no NULLs)

| value | band       | rows       | distinct domains |
| ----- | ---------- | ---------- | ---------------- |
| 10    | 1–10       | 29,414,359 | 18,623,934       |
| 50    | 11–50      | 5,248,805  | 3,584,356        |
| 200   | 51–200     | 1,588,176  | 1,127,979        |
| 500   | 201–500    | 540,523    | 390,455          |
| 1000  | 501–1000   | 180,315    | 129,908          |
| 5000  | 1001–5000  | 151,791    | 106,698          |
| 10000 | 5001–10000 | 32,813     | 20,902           |
| 10001 | 10001+     | 52,992     | 31,906           |

The "1–10" band also catches every row with unknown size: 79% of all rows are 10.

### Location format

- **Last comma part = country.** Largest by rows: united states 9,337,983 · united kingdom 3,308,465 · india 2,289,663 · france 2,198,050 · brazil 1,866,706 · spain 1,285,873 · china 1,261,082 · germany 1,231,089 · canada 960,833 · australia 885,121 · netherlands 855,084 · italy 759,448 · belgium 488,249 · south africa 415,032 · mexico 404,732.
- **Shapes, by number of comma parts:**
  - 1 part: 2.4M rows, country only, e.g. `"united states"` (170,605 rows).
  - 2 parts: 0.9M rows, e.g. `"new york, united states"` or `"delaware, united states"` (city or state).
  - 3 parts: 30.2M rows, `"city, state, country"`.
  - 4–6 parts: about 24k rows, e.g. `"wien, liesing, wien, austria"`.
- **Use `TRIM(SPLIT_PART(location, ',', -1)) = 'united states'` for a country**, not `ILIKE '%, united states'`, which misses the bare `"united states"` rows.
- **State = `TRIM(SPLIT_PART(location, ',', -2))` when the country matches.** Largest: california 1,372,233 · texas 776,792 · florida 688,813 · new york 657,756 · illinois 341,402.
- **Watch for ambiguity:** "georgia" (US state vs the country), "washington" (state vs DC), and "new york" city vs state. Always pair the state with the country, and match the city as the first part.

### Industry (147 distinct, old LinkedIn taxonomy, lower case)

`tam.py catalog` returns the labels with counts for a plan. Top 60 for US companies, by rows:

```
NULL 1,828,008 (≈20% of US rows)
medical practice 470,747 · construction 393,360 · real estate 284,528 · hospital & health care 275,480
individual & family services 245,899 · information technology and services 237,234 · retail 235,761
restaurants 234,323 · marketing and advertising 227,808 · health, wellness and fitness 203,853
management consulting 181,898 · computer software 178,956 · non-profit organization management 174,112
financial services 164,148 · internet 125,196 · insurance 109,530 · hospitality 101,782
religious institutions 100,286 · entertainment 97,036 · automotive 96,312 · food & beverages 94,599
consumer services 91,098 · civic & social organization 86,639 · design 86,341 · law practice 83,761
accounting 82,204 · education management 78,649 · transportation/trucking/railroad 76,073
higher education 73,481 · legal services 73,122 · professional training & coaching 71,731
consumer goods 70,485 · apparel & fashion 68,656 · facilities services 58,433 · sports 57,699
staffing and recruiting 56,933 · mental health care 56,594 · media production 53,951
architecture & planning 48,746 · oil & energy 48,638 · photography 48,176 · food production 47,310
telecommunications 47,269 · events services 46,822 · music 46,241 · environmental services 45,719
government administration 44,506 · primary/secondary education 43,457 · wholesale 42,201
electrical/electronic manufacturing 41,899 · investment management 40,177 · research 37,920
medical devices 36,617 · publishing 34,948 · mechanical or industrial engineering 34,947
machinery 34,941 · building materials 32,473 · leisure, travel & tourism 32,050 · cosmetics 31,927
graphic design 31,655
```

### Coverage by size band (US)

| band       | founded % | domain % | industry % |
| ---------- | --------- | -------- | ---------- |
| 1–10       | 32.8      | 65.7     | 76.8       |
| 11–50      | 43.4      | 67.3     | 89.3       |
| 51–200     | 65.6      | 76.4     | 96.5       |
| 201–500    | 67.8      | 76.0     | 98.2       |
| 501–1000   | 69.8      | 76.1     | 98.8       |
| 1001–5000  | 69.4      | 73.1     | 98.9       |
| 5001–10000 | 66.0      | 68.7     | 98.6       |
| 10001+     | 63.3      | 68.3     | 99.1       |

**`year_founded` coverage is poor overall (37%) and only fair for 51+ employees (about 66–70%).** An "Include only founded ≥ X" filter silently drops every company with no year: a third of mid-size firms and two thirds of small ones. Say so in the row note, or use an Exclude of the unwanted years, which keeps unknowns.

### Writing queries

- **Keyword matching is fast enough:** several `ILIKE` or `REGEXP_LIKE` name terms over all 37M rows take 3–5 s. Repeating a long keyword regex in many columns can hit the 30 s stop; `tam.py` then counts in batches.
- **One query can hold a whole funnel** in about 6 s: dedupe by domain in a CTE, then one `COUNT_IF` per funnel row and segment.

```sql
WITH c AS (SELECT normalized_domain, company_name, industry, location, employee_count, year_founded
           FROM companies WHERE normalized_domain IS NOT NULL AND company_name NOT ILIKE '%stealth%'
           QUALIFY ROW_NUMBER() OVER (PARTITION BY normalized_domain ORDER BY employee_count DESC NULLS LAST) = 1),
f AS (SELECT *, TRIM(SPLIT_PART(location, ',', -1)) = 'united states' AS f1,
             industry IN ('computer software','information technology and services','internet') AS f2,
             employee_count IN (50,200,500) AS f3,
             NOT COALESCE(REGEXP_LIKE(company_name, '.*(consult|agency|staffing).*', 'i'), FALSE) AS f4 FROM c)
SELECT COUNT(*) all_domains, COUNT_IF(f1) s1, COUNT_IF(f1 AND f2) s2, COUNT_IF(f1 AND f2 AND f3) s3,
       COUNT_IF(f1 AND f2 AND f3 AND f4) s4, COUNT_IF(f1 AND f2 AND f3 AND f4 AND year_founded >= 2010) seg_young FROM f
```

- **NULL semantics matter.** `NOT REGEXP_LIKE(NULL…)` is NULL, which counts as false, and `industry NOT IN (…)` drops NULL-industry rows. For **Exclude** filters, wrap each test in `COALESCE(…, FALSE)` before negating, so "exclude X" never also drops unknowns. For **Include only** filters, unknowns are dropped by design. Say so in the row note, e.g. "20% of US companies have no industry".
- For standard filters use `tam.py`, which does all of this.

---

## 3. Tools and prices

| Tool                                                            | Free?                      | Price                                                                           | Inputs                                                                                                                                                                                                                   | Returns                                                                                                                      |
| --------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `free_simple_company_search`                                    | **Yes**                    | Free                                                                            | `sql`                                                                                                                                                                                                                    | rows: name, domain, industry, location, linkedin_url, size band, year_founded                                                |
| `free_company_bulk_lookup`                                      | **Yes**                    | Free                                                                            | `domains[]`, `linkedin_urls[]`, `company_names[]` (≤1,000 keys, exact match)                                                                                                                                             | up to 5 matches per key: name, domain, industry, location, LinkedIn, headcount, founded                                      |
| `free_company_lookup`                                           | **Yes**                    | Free                                                                            | one company per row in a play (batched ≤100 rows)                                                                                                                                                                        | same fields                                                                                                                  |
| `crustdata_v3_company_identify`                                 | **Yes**                    | Free                                                                            | `domains`/`names`/`professional_network_profile_urls`/ids, ≤25 per call, one id type per call                                                                                                                            | candidate domains and LinkedIn, `basic_info` (industry, employee range, founded when available). Name matches are unverified |
| `hunter_discover`                                               | **Yes**                    | Free                                                                            | `query` (natural language), `similar_to {domain}`, `industry`/`headquarters_location`/`headcount`/`company_type`/`keywords`/`technology` include/exclude                                                                 | ≤100 domains (raising `limit` or a non-zero `offset` needs Hunter Premium), plus `meta.results` total                        |
| `discolike_count`                                               | **Yes**                    | Free                                                                            | see §4                                                                                                                                                                                                                   | `count`                                                                                                                      |
| `forager_organization_search_totals`                            | **Yes**                    | Free                                                                            | see §4                                                                                                                                                                                                                   | `total_search_results`                                                                                                       |
| `icypeas_count_companies`                                       | **Yes**                    | Free (10 req/s)                                                                 | see §4                                                                                                                                                                                                                   | `total`                                                                                                                      |
| `prebuilt/company-search`                                       | No (often \$0 in practice) | **\$0.012 avg, \$0.008 median, \$0.163 max per result** (observed, not a quote) | `hq_locations`, `industries`, `employee_min/max`, `funding_rounds`, `funded_after`, `technologies`, `hiring_keywords`, `query`, `exclude_domains`, `limit`, `coverage`, `verify` (~0.07/company), `roles` (~1.6/company) | companies dataset with `employee_range`, `source_attempts`. Free DB first when there's no funding filter, then paid sources  |
| `prebuilt/company-to-info`                                      | No                         | **\$0.091 avg, \$0.10 median, \$0.105 max per run**                             | `domain` or `company_name`                                                                                                                                                                                               | domain, LinkedIn, industry, headcount, HQ, founded, funding                                                                  |
| `limadata_enrich_company`                                       | No                         | **\$0.028 per call**                                                            | `domain` or `linkedin_url`                                                                                                                                                                                               | firmographics: headcount, industry, revenue, funding, locations, socials, traffic, jobs, tech                                |
| `discolike_discover`                                            | No                         | **\$0.0042 per company returned**                                               | the same filters as `discolike_count`, plus seed `domain[]` (lookalikes, ≤10), `icp_text`, `icp_prompt`, `negate_*`, `max_records` (5–10,000, default 500)                                                               | companies (domain, name, …). Website-first, strong SMB coverage                                                              |
| `ai_ark_company_search`                                         | No                         | \$0.0014 per result                                                             | account filters, incl. lookalike                                                                                                                                                                                         | companies                                                                                                                    |
| **Competitors / lookalikes**                                    |                            |                                                                                 |                                                                                                                                                                                                                          |                                                                                                                              |
| `hunter_discover` with `similar_to`                             | **Yes**                    | Free                                                                            | `{"similar_to":{"domain":"acme.com"},"headquarters_location":{"include":[{"country":"US"}]}}`                                                                                                                            | up to 100 domains. Hunter doesn't strictly hold its country filter                                                           |
| `contextdev_get_web_competitors`                                | No                         | \$0.008 avg, \$0.01 max per call                                                | `domain`, `numCompetitors` (default 5)                                                                                                                                                                                   | `competitors[{name, domain, description, confidence, sourceUrls}]`, with web evidence                                        |
| `buyercaddy_get_competitors`                                    | No                         | \$0.014 per call                                                                | `domain`                                                                                                                                                                                                                 | up to 50 competitors                                                                                                         |
| `predictleads_company_similar_companies`                        | No                         | \$0.056 per result                                                              | domain                                                                                                                                                                                                                   | similar companies, with a reason for the top 20                                                                              |
| `edges_linkedin_extract_similar_companies`                      | No                         | \$0.042 per result                                                              | LinkedIn company                                                                                                                                                                                                         | LinkedIn "similar pages"                                                                                                     |
| `leadmagic_competitors_search` / `leadmagic_company_lookalike`  | No                         | \$0.168 per result                                                              | domain/name                                                                                                                                                                                                              | competitors / lookalikes                                                                                                     |
| `owler_find_company_competitors`, `g2_find_product_competitors` | \$0 with your own key      | needs the user's own provider key                                               |                                                                                                                                                                                                                          |                                                                                                                              |
| **Reading a website cheaply**                                   |                            |                                                                                 |                                                                                                                                                                                                                          |                                                                                                                              |
| `contextdev_get_web_scrape_markdown`                            | No                         | **\$0.001 avg**, \$0.008 max per call                                           | URL                                                                                                                                                                                                                      | page as Markdown                                                                                                             |
| `deepseek_fetch`                                                | No                         | \$0.0011 per call                                                               | URL                                                                                                                                                                                                                      | title and Markdown                                                                                                           |
| `exa_contents`                                                  | No                         | \$0.0014 per returned text/highlight/summary per page                           | URLs                                                                                                                                                                                                                     | text, summary, highlights                                                                                                    |
| `discolike_extract`                                             | No                         | \$0.0042 per URL                                                                | URL or domain (homepage)                                                                                                                                                                                                 | text and outbound links                                                                                                      |
| `contextdev_post_brand_ai_query`                                | No                         | \$0.008 avg                                                                     | domain plus question                                                                                                                                                                                                     | facts from the site                                                                                                          |

**What enrichment costs for 500 rows:**

| Option                                                                                       | Price                                 | 500 rows                                                                 |
| -------------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------ |
| `contextdev_get_web_scrape_markdown` (homepage read to confirm fit)                          | ≈\$0.001 per page                     | **≈\$0.50**                                                              |
| `discolike_discover` (SMB / website-first lists, or lookalikes of the user's best customers) | \$0.0042 per company                  | **\$2.10**                                                               |
| `prebuilt/company-search` (only needed for funding, tech or hiring filters)                  | \$0.012 avg per result, up to \$0.163 | **≈\$6** (worst case far more)                                           |
| `limadata_enrich_company` (headcount, revenue, funding, tech)                                | \$0.028 per company                   | **\$14.00**                                                              |
| `prebuilt/company-to-info`                                                                   | \$0.091 per run                       | **\$45.50**: too expensive for list building; keep it for single lookups |

- **Paid steps just run** while the whole run stays within \$10 in total. Ask once, only when the next step would pass it. When you quote `prebuilt/company-search`, give both the average and the max, and cap it with `--max-usd`.
- **Re-checking a few rows for free:** `free_company_bulk_lookup` or `crustdata_v3_company_identify`.

---

## 4. Free count tools as a sanity check on TAM size

| Tool                                 | Industry                                                                                                             | Location                                                                                                | Size                                                    | Notes                                                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `discolike_count`                    | `category[]` from 54 fixed enums (SOFTWARE, SAAS, RESTAURANTS…). `+` requires one. `negate_category`                 | `country[]` ISO-2 or regions (EU, DACH…), `state[]` (needs exactly one country), `negate_country/state` | `employee_range: "min,max"`, mapped to the same 8 bands | also phrase_match / negate_phrase_match (site text), tech_stack, business_model (B2B/B2C), revenue, start_date |
| `forager_organization_search_totals` | `industries: int[]` (IDs from the free `forager_industry_autocomplete`), `industries_exclude`                        | `locations: int[]` (IDs from the free `forager_location_autocomplete`; US = 10, California = 275)       | `employees_start/end` (exact numbers)                   | also founded dates, funding, revenue, web tech, job posts, `description` text                                  |
| `icypeas_count_companies`            | `industry {include, exclude}`, **new LinkedIn labels** ("Software Development" works, "Computer Software" returns 0) | `location {include, exclude}`, e.g. "United States" or "US"                                             | `headcount {">=", "<="}`                                | also name, keyword, type, domain                                                                               |

**The same filter in each tool (US · software · 51–200 employees):**

| Source                                                                 | Input                                                                                                                                 | Count     |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| Free table, `industry='computer software'`, band 200, distinct domains | SQL                                                                                                                                   | **9,250** |
| `discolike_count`                                                      | `{"country":["US"],"category":["SOFTWARE"],"employee_range":"51,200"}`                                                                | **7,617** |
| `forager_organization_search_totals`                                   | `{"industries":[25],"locations":[10],"employees_start":51,"employees_end":200}`                                                       | **5,819** |
| `icypeas_count_companies`                                              | `{"query":{"location":{"include":["United States"]},"industry":{"include":["Software Development"]},"headcount":{">=":51,"<=":200}}}` | **5,608** |

- **On a narrow filter they agree within a factor of about 1.7,** and the free table is usually the highest: it holds stale pages and sizes by band.
- **On broad filters they differ by about 3×.** US totals run from 6.1M distinct domains (free table) to 20.1M (DiscoLike, which is website-first and counts many tiny sites).
- **The definition moves the number a lot.** Free table: software + internet + IT services is 26,759 domains, against 9,250 for software alone.
- **Show one total, from the free table,** and never call it exact. A second count is a silent check for you, never a range on the page.

---

## 5. Limitations

1. **Headcount is a band, not a count.** Only the 8 band tops exist. Ranges inside a band (e.g. 51–100) can't be measured. Round out to the band, and say so.
2. **"1–10" is also "unknown".** 79% of rows sit in the 10 band, so small-company counts are inflated.
3. **One snapshot, 2026-10-27.** Expect dead companies, and no signal for recent growth.
4. **Duplicates.** Several rows can share one domain (chains, franchises, misattributed records). Always count distinct `normalized_domain`.
5. **About a third of rows have no domain,** so they can't be enriched by domain or deduped against a CRM.
6. **Industry is the old 147-label LinkedIn taxonomy**, with about 20% NULL in the US. It doesn't match DiscoLike's or Icypeas' labels, so mapping between them is approximate.
7. **`year_founded` is 37% filled** (about 66–70% for 51+ employees).
8. **Location strings vary** (1–6 parts, ambiguous names). Match the country by its last part and the state by its second-to-last part paired with the country.
9. **No funding, revenue, tech stack, website text or description** in the free table. Those need a paid check, or a free count tool (DiscoLike `phrase_match`/`tech_stack`, Forager funding/tech) for counting only.
10. **Name keywords are a weak proxy for categories** like "competitors". Keyword-defined categories are _approximate_, and must be labelled that way and shown with examples.
11. **`hunter_discover` (free) is capped at 100 results** with no paging on a non-Premium plan, and doesn't strictly honour its location filter.
12. **Local play runs register a personal draft** in the workspace and use sandbox minutes.
13. **`prebuilt/company-search` has only an observed average price.** It can fall through to paid sources when the free table can't fill the limit, so treat it as paid.

## 6. Labels for the numbers

- Counts from the free table: "measured in the free company database (snapshot 2026-10-27)". Never "exact".
- Size ranges that cross a band: "approximate · rounded to 51–200".
- Keyword categories (competitors, chains): "approximate · name rule", with examples.
- Founded filters: "N companies with no founding year dropped".
