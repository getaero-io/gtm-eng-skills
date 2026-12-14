Use a customer-owned Surfe API key from an API-enabled account.

Search companies with `filters`, or people with `payload.companies` and `payload.people` criteria. Preserve the original filters when passing `nextPageToken` back as `pageToken`. Limits are 1 to 200 per page. Search results preserve Surfe's original response fields.

Person enrichment requires a `linkedinUrl`, or `firstName`, `lastName`, and `companyName` or `companyDomain`, for each person. Request at least one `include` field. The request's `linkedinUrl` differs in casing from response fields such as `linkedInUrl`. Company enrichment takes up to 500 companies identified by `domain`. Reverse email enrichment takes `payload.people` with `email`.

Launch actions create asynchronous jobs. Keep the returned `enrichmentID` and pass it as `id` to the corresponding get action. Reverse email jobs use `surfe_get_people_enrichment`. The caller manages polling; Surfe recommends approximately one status read per second. A completed get action means a snapshot was read; inspect the upstream `status`, `percentCompleted`, and row results for progress. Do not infer job completion from an HTTP 200 or an empty partial result. Optional notification webhook URLs cause Surfe to POST results to your endpoint.

Personal email enrichment requires Surfe enablement and ignores mobile inclusion. Unset email type uses the connected company's setting. The connected account's plan, quotas and usage charges apply. These BYOK actions do not use the Deepline balance.
