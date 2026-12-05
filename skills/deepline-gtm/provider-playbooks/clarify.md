# Clarify

Connect a personal or workspace API key from Clarify Settings → API Keys.
Pass the workspace slug from the Clarify URL as `workspace`; pass `person`,
`company`, `deal`, or a custom `c_*` object as `object`.

Use `clarify_get_schemas` to discover fields, then `clarify_get_resources` to
search records. Filters use exact values or Clarify operators; for example
`filter: { email_addresses: "person@example.com" }`. Nested `page`, `filter`,
and `sortOrder` objects are encoded as bracketed query parameters.

Keep JSON:API `data`, `attributes`, `relationships`, `included`, `links` and
`meta` envelopes intact. Follow pagination links until `links.next` is null;
an empty activity page can still have a next page. Each tool call fetches one
page. SQL queries are read-only, require workspace enablement, and should use
ORDER BY for stable pagination. Large integer SQL results remain strings.

For record upserts, use `clarify_create_record` with `match_on` naming a unique
field. Writes may trigger customer-configured workflows and notifications;
`silent` only suppresses the notifications documented by Clarify. Deepline does
not bill for this connector; Clarify account charges and limits still apply.

The connector uses the documented 2026-10 API version. OAuth-only account
administration, CSV exports, the live transcript stream and CLI login setup
are excluded. Media-upload actions return provider upload instructions; callers
must complete the separate upload before confirming it.
Async schema replacement, custom-object deletion and relationship-field deletion
are excluded because the published API has no task-status endpoint. Creating
objects and fields and reading schemas remain available.
