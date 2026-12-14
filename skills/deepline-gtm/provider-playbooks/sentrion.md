# Sentrion Guidance

Use Sentrion for hiring-signal research, job title backfills, and job market intelligence.

- Use `sentrion_company_jobs_search` when the company LinkedIn URL is known. It requires `company_linkedin_url`; with only a domain, resolve the LinkedIn company URL first.
- Use `sentrion_jobs_search` for broad market searches across companies (location, department, industry, keyword, seniority, salary, job board), including backfilling job titles from open postings.
- Use the historical actions for past or closed postings back to 2020; they cost twice as much per job as current searches.
- Paginate with `search_after` when `result.data.search_after` is non-null.
- Prefer narrow filters and an explicit, small `limit` (max 100 per page) when exploring; each returned job is billed and successful empty searches are free.
- A response with `success: false` is a provider failure, not an empty result.
