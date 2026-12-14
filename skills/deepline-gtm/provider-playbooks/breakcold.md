# Breakcold

Use your own Breakcold personal API key with access to the requested CRM workspace. Workspaces and records remain in that customer account. The universal `rest.breakcold.com/api/v1` origin routes to the account's region. No platform credential or OAuth refresh is provided.

Discover authorized workspaces, CRM objects, field definitions and select options first. The current API models people, companies, deals and custom objects as records. To create a person, supply the workspace, the person object type and values keyed by its field slugs. Search records with `searchScope: all` to include indexed email/text-like fields. This is not a separate legacy lead API. `display` searches display names only. Searches do not include notes, conversations, relation target names or numeric/date fields.

List workspaces and list records return one cursor page. Pass `pagination.cursor` as the next `cursor` while `hasMore` is true. No automatic traversal is performed. Query `fields` is the provider's comma-separated field selection string.

Create and update write real customer records. Workspace configuration can trigger automatic enrichment and outbound webhooks. Multiselect updates append by default; `multiselectMode: replace` replaces provided selections, and an empty array clears a multiselect field. Record field validation, required fields/defaults and valid object/option IDs are enforced by Breakcold.

The optional organization-selection header is omitted because API keys already carry their organization. No signed-in-user token organization selector is exposed. The optional provider Idempotency-Key is handled by Deepline's shared HTTP path when a trusted runtime provider-operation identity is present. An independent manual execution is a new call and can repeat writes or create duplicate records. The connector does not declare ambiguous write retries safe.

All eight tools are BYOK and no-bill in Deepline. Breakcold's own plan limits, API token charges and permissions remain on your account. No inbox sends, destructive operations, archive/restore, CRM setup writes, meetings, notes/tasks, or webhook registrations are included.
