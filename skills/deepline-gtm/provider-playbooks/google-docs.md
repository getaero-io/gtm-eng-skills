# Google Docs

Supply a customer-owned Google OAuth access token. Use `https://www.googleapis.com/auth/documents.readonly` for document reads or `https://www.googleapis.com/auth/documents` for creation and edits. Google also supports `drive.file` for files explicitly granted to the token's application. The token's project must enable the Docs API. API keys and a Sheets-only OAuth grant do not authorize document access.

This connection stores an access token only. It cannot refresh tokens, obtain new scopes or reuse your Sheets connection. If Google rejects an expired/revoked token, obtain a new authorized access token and replace the saved credential. A permission error can also mean the token lacks scope or access to the document.

Use a document ID from the document URL; this API has no document listing or file-permission endpoint. `get_document` with `includeTabsContent: true` returns all tabs and child tabs in their original tree. Without it, only the first tab's text fields are populated. Preserve the tab IDs and structural start/end indexes.

`create_document` creates a blank document using the title. Google ignores other Document fields, so this integration rejects those fields. Use the returned document ID with `batch_update_document` to insert content.

Each batch request item must contain exactly one supported operation. Batch updates are synchronous, ordered and atomic. They can insert, replace, format or delete document content. Read the current document before index-based edits and use `writeControl.requiredRevisionId` or `targetRevisionId` as documented for concurrent editing. A batch returns ordered replies, including empty objects for requests with no reply; read the document again to inspect the full new content. Do not blindly repeat a creation or a non-idempotent edit after an ambiguous transport failure.

Only the 33 request variants in the published contract are supported. Newer comment, suggestion, dropdown, person/date/rich-link and tab-creation/deletion/property-edit variants are unavailable. Existing published tab selectors remain supported. Unspecified tab targets usually affect the first tab; replace-all-text and named-range operations can instead affect all tabs. Use explicit tab criteria when needed.
