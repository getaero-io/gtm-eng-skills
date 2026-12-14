<!-- skill-tool-field: pursuit_id -- Pursuit account identifier accepted by contact lookup, not a tool ID. -->

# Pursuit

Connect your own Pursuit API key. Search US government entities, enrich accounts and contacts, validate a CRM contact, or read research already in your Pursuit account. Deepline does not bill for these tools; Pursuit applies your account terms.

Use the account search response's `total_count` to size a market. Follow `next_cursor` with the same filter to retrieve later pages. Account type codes come from the account-types tool. Account enrichment needs `display_name` and a state; contact lookup accepts `pursuit_id` instead.

Research workbook access covers the API key's whole account, including private workbooks and workbooks belonging to other users. The tools read existing research; they do not launch new research or change signal profiles. A research job read can return `running`, `completed`, or `failed`.

Cell export returns completed cells only. Group by `record_type` and `record_id`, and upsert by those fields plus `column_id`. Use the server's `next_updated_after` watermark for the next incremental pass; preserve the same `updated_after` on every cursor page. Deleted cells are not reported as removals.
