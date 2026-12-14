# Ironclad

Connect your own user-bound authorization-code OAuth bearer token for the US production Ironclad account (`https://ironcladapp.com`). API Access must be enabled/purchased on that customer account. This connector does not exchange or refresh OAuth tokens; replace expired tokens in your connection. EU and demo hosts are outside this initial scope.

Read contract workflows and repository records, then retrieve their field schemas when interpreting custom metadata. IDs may be opaque workflow/record IDs or the documented Ironclad ID. Template IDs refer to published workflow designs. List pages are zero-based and limited to 100 results. `form=launch` is required for listing workflow schemas.

Client-credentials OAuth tokens are unsupported in this connector because they require user impersonation headers. Use an authorization-code token that acts as its authorized user. Required read scopes: `public.workflows.readWorkflows`, `public.workflows.readSchemas`, `public.records.readRecords`, `public.records.readSchemas` as appropriate.

This scope reads metadata only. It does not launch or mutate workflows, send signatures, download documents, manage webhooks, or provide arbitrary HTTP requests. Clay exposes a generic authenticated HTTP action; these seven typed operations are a bounded REST subset rather than full generic HTTP parity.

Preserve provider response objects as returned. Records use current `properties`; do not rewrite them to `addProperties`. The old vendor entity-reference guide uses `addProperties` and partial workflow responses that omit fields required by the current OAS. Those exact examples remain negative evidence. Passing examples are explicitly schema-derived synthetic fixtures; no owned-account live payload was available.
