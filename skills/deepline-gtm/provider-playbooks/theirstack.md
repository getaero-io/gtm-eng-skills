# TheirStack Agent Guidance

## Decision Framework

**Use TheirStack when:**

- You need tech-stack-driven company discovery (TheirStack's core strength)
- You need job posting data as a hiring intent signal
- You need to enrich a known company's tech stack

**Do not use TheirStack when:**

- You need to filter by MX/email provider such as Microsoft 365, Office 365, Google Workspace, or Gmail. `theirstack_company_search` has no `company_email_provider` filter. Discover an action whose current schema explicitly supports the required email-provider filter.

TheirStack has no people/contact enrichment or person database search.

## Operation Sequence

1. **Validate keyword slugs first (free):** Use `theirstack_catalog_keywords` to look up the correct keyword slug (e.g., `react`, `salesforce`, `hubspot`) before running a paid company or job search.

2. **Look up industry IDs (free):** To filter by industry, use `theirstack_catalog_industries` to find the numeric industry ID, then pass it as `industry_id_or` or `industry_id_not` (IDs follow LinkedIn Industry Codes V2).

3. **Company discovery:** Use `theirstack_company_search` with `company_keyword_slug_or` or `company_keyword_slug_and`. For precision, use `_and`. For broad reach, use `_or`.

4. **Hiring signals:** Use `theirstack_job_search` to find companies actively hiring for specific roles or technologies. Always provide `posted_at_max_age_days` or a company filter — the API requires at least one.

5. **Count before a large search:** Use `theirstack_job_search` with `include_total_results: true` and `limit: 1`. A matching count returns and bills one job at the published Deepline per-result price; no matches return and bill zero jobs. Totals require TheirStack to scan the full matching dataset, so broad filters or long date windows can take up to two minutes.

6. **Tech stack enrichment:** Use `theirstack_technographics` for a single known company — provide `company_domain` when possible (most reliable identifier).

7. **Check balance:** Use `deepline billing balance` before large batch runs.

## Key Filters

- **Keyword slugs** use kebab-case (e.g., `react`, `node-js`, `salesforce`). Use `theirstack_catalog_keywords` to find the exact slug first.
- **Field names differ by endpoint:** `theirstack_company_search` and company-level filters on `theirstack_job_search` use `company_keyword_slug_*`; job text filters on `theirstack_job_search` use `job_keyword_slug_*`; `theirstack_technographics` uses `keyword_slug_or`.
- **No email-provider filter:** do not invent `company_email_provider`, `email_provider`, `mx_provider`, or similar fields for TheirStack company search.
- **Country codes** are ISO 2-letter (e.g., `US`, `GB`, `DE`).
- **Funding stages:** `seed`, `series_a`, `series_b`, `series_c`, `growth`, `ipo`.
- **Job seniority:** `senior`, `junior`, `manager`, `director`, `vp`, `c_level`.

## Cost Awareness

- Company search is billed per company returned and is the most expensive of these
  operations. Use `limit: 10` for exploration.
- Job search is billed per job returned and is cheaper per row. Safe to use with `limit: 25`.
- Technographics is billed per company lookup, regardless of result count.
- Catalog keyword and industry lookups are free.
- `deepline tools describe <tool> --pricing-only` shows the US dollar price per
  returned company or job. Estimate a search as `limit` times that price; TheirStack
  returns up to 25 rows when `limit` is omitted.

## Common Mistakes

- Forgetting to provide a time filter OR company filter on job search → API returns error
- Using display names for keywords instead of slugs → no results
- Sending `industry_or` / `industry_not` industry names → rejected; use `industry_id_or` / `industry_id_not`
- Reusing `keyword_slug_or` from technographics in `theirstack_company_search` → use `company_keyword_slug_or` instead
- Using Prospeo-style MX filters such as `company_email_provider` in `theirstack_company_search` → TheirStack does not support email-provider filtering
- Setting `limit` too high on company search → expensive
- Fetching years of job results in one request → use non-overlapping windows of 180 days or less; keep `include_total_results: false` when totals are not needed

## Retired Fields

- `blur_company_data` is retired on job and company search: it is never sent to TheirStack and there is no free blurred preview. Every returned row bills at the published per-result price. For counts, use `include_total_results: true` with `limit: 1`.
- `order_by` is retired on `theirstack_job_search` only and is never sent upstream. Company search `order_by` still works.
- `industry_or` and `industry_not` (industry names) are retired. Pass `industry_id_or` / `industry_id_not` instead, with IDs from `theirstack_catalog_industries` (or LinkedIn Industry Codes V2). A non-empty `industry_or` / `industry_not` is rejected with a hint rather than mapped from name to ID in-process: this avoids a large static name-to-ID map and a synchronous lookup in the paid search path.
