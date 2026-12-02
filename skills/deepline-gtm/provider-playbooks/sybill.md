<!-- skill-tool-field: salesforce_crm -- Native Sybill source name accepted by sourceId, not a tool ID. -->

# Sybill

Use your own Sybill API key, created in Sybill under Settings → Integrations → API Keys. Each key has one or more permissions: Export (`read`) for list and get tools, Import (`ingest`) for imports, updates and deletes, and Ask Sybill (`ask_sybill`) for questions. A missing permission returns 403. Use the health check to see a key's scopes.

Keys act for the organization, not a person. Reads exclude private records owned by individual users.

List conversations first, then get one by ID for its transcript, AI summary and recording links. Lists of conversations, deals, accounts, messages, rows and documents return one cursor page of at most 50. Pass `pagination.nextCursor` as `cursor`, repeat the same filters, and stop when `hasMore` is false. Sources and object types return everything at once.

`sourceId` filters conversations, messages and documents by a custom source UUID or a native name such as `gong`, `gmail`, `salesforce_crm` or `chat_upload`. Rows take only a custom source UUID. Deal and account IDs are the CRM's own IDs.

Ask Sybill answers one question per call and waits up to 60 seconds. If the status is `running`, wait five seconds and call the result tool with the returned thread and run IDs. Do not ask again: that starts another run.

To import, create a source, then supply its `sourceId` and your own stable `id`. Rows also need an object type. Records are private by default and need at least one valid `ownerEmails` entry; set `public: true` to make them visible to the read tools. Importing a message never sends it. Processing is asynchronous, so transcripts, summaries and search can lag. Request bodies are limited to 10 MB.

Update and delete imported records by `sourceId` plus `remoteId`, the `id` you supplied. Updating an object type's `fieldDefinitions` replaces the whole field list. Imports can reprocess a record when repeated, and Sybill publishes no idempotency key, so Deepline does not retry a failed write straight away. A durable Play can still send a write or an Ask Sybill question again later after a 5xx; set `retry: { maximumAttempts: 1 }` on the call to prevent that.

Limits are per key: 60 requests a minute, 1,000 an hour and 10,000 a day. Deepline does not bill for these tools; your Sybill plan limits apply.
