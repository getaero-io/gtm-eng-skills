# Customer.io App API

Use this integration with your own Customer.io workspace. Store a private server-side key or legacy App API key and select the exact App API origin for your workspace: `https://api.customer.io` in the US or `https://api-eu.customer.io` in the EU. Requests stay on that selected origin, including redirects.

Adding or updating people, recording events and changing manual segment members use the separate Customer.io Track API connection, because Customer.io serves them from another host. Legacy App keys do not work there.

**Tools that message real people:** `customer_io_send_*`, `customer_io_trigger_broadcast`, `customer_io_schedule_newsletter`, `customer_io_create_newsletter` (with `send_now` or `scheduled_at`) and the live notification tools. Confirm the audience and content with the user first. `customer_io_trigger_broadcast` with no audience uses the broadcast's own recipients. Customer.io allows one broadcast trigger every 10 seconds.

**Tools that delete or replace:** every `delete` tool is permanent unless its description says otherwise. `customer_io_update_collection`, `customer_io_update_collection_contents` and the transactional content updates replace the whole content. Content updates to a live automation or broadcast apply to later messages. Design Studio and drag-and-drop content cannot be edited here.

A send, create or delete whose connection drops or times out is not retried, but a Play can resend after a provider 500, 502 or 503 error. Set `retry: { maximumAttempts: 1 }` to prevent that. Check the list or status tool before sending again.

Exports and bulk imports run in the background: start one, then read its status. A finished export gives a temporary download link. Cursor responses use `next`; pass that value as `start` where supported.

Filters are passed to Customer.io as given: use `segment`, `attribute`, `and`, `or` and `not` (object searches use `object_attribute`).

Uploading a file asset is unavailable because it needs a binary upload. Public keys and cross-workspace service-account keys are unsupported. The Pipelines and Design Studio APIs are not part of this integration.
