Apollo supports managed synchronous people/company enrichment and search when
Deepline's reseller connection is provisioned. A connected customer key takes
precedence. Managed enrichment costs $0.048 per
qualifying record; a demographic match can be billable even without an email.
Company search costs $0.048 per page, not per returned company.

Phones, waterfall enrichment, asynchronous callbacks/polling, news, job postings,
CRM/account administration and sequencing require the customer's own Apollo key.
Do not route these operations through the managed account. Use discovery's
connection status before execution. Preserve Apollo attribution and keep results
within the recipient's workspace; downstream resale and AI model training are
not permitted.

`apollo_search_people` is a free preview search. Apollo intentionally
obfuscates last names in its results. Use `apollo_search_people_with_match` when
the workflow needs full names or matched contact records.

Do not use `apollo_search_people` as the first pass for "find people with these
titles at these companies". The masked results have no LinkedIn URL, email or
company domain (only the organization name), so each row has to be resolved
again by name prefix. `search_contact` returns full names, titles and LinkedIn
URLs for one company per call and is the default for that job, even across
thousands of domains. Apollo's 200 calls/min limit is enforced per key, so
parallel callers share it and get 429s.

<!-- skill-tool-compat: apollo_people_search -- Explains billing when an existing workflow still uses this hidden alias. -->
<!-- skill-tool-compat: apollo_people_search_paid -- Explains billing when an existing workflow still uses this hidden alias. -->

`apollo_people_search` and `apollo_people_search_paid` are hidden deprecated
aliases. Existing stored workflows forward to `apollo_search_people_with_match`
for compatibility and automatically perform paid matching, including with your own credentials. Use `apollo_search_people` for free masked preview, or `apollo_search_people_with_match` for full matched identities in all new workflows.

For asynchronous phone or waterfall results, read `request_id_exact` from the
launch response and pass that string as `request_id` to
`apollo_poll_webhook_result`. The exact field is preserved from the original
provider JSON before numeric parsing, including in saved results. Unsafe integer `request_id` values are returned as exact strings; safe numeric
values retain their numeric type. Previously saved unsafe numeric values may
have lost precision; converting that number to a string cannot repair it.
In a Play result, the authoritative field is
`result.toolResponse.rawV2.request_id_exact` (or the same field within the
provider's `data` envelope). Read this raw value when constructing the poll.

Mobile phone reveal is asynchronous. Use `reveal_phone_number: true` with
`poll_only: true`, omit `webhook_url`, and poll `apollo_poll_webhook_result`
using the exact returned `request_id`. Preserve large IDs as strings. A
completed initial match does not mean phone numbers are ready. Wait while the
poll is `running`, following `retry_after_seconds` when supplied. Read the
completed `webhook_result.people[].phone_numbers` and join people by `id`.
Unknown, expired, or invalid IDs are terminal errors. For callback delivery,
supply your own callback URL and omit `poll_only`. A pending result can be
polled again after the returned delay. For details, see the
[Apollo polling reference](https://docs.apollo.io/reference/poll-webhook-result).
