# Customer.io Track API

Writes people, events and segment members to your own Customer.io workspace. Store a private server-side key and select the exact Track origin: `https://track.customer.io` in the US or `https://track-eu.customer.io` in the EU. Legacy Site ID and Track API key pairs, public keys and service-account keys are unsupported. `customer_io_track_get_region` tests the connection.

Adding people, changing attributes and recording events can start automations that message real people. Confirm before writing to a live workspace.

- `customer_io_track_upsert_person` adds or updates one person. `identifier` is an email, ID or `cio_id`. Set `_update` to true to change only existing people. Custom attributes go beside the named fields.
- `customer_io_track_add_people_to_segment` and `customer_io_track_remove_people_from_segment` take up to 1,000 IDs for one manual segment. Create or find the segment with the `customer_io` tools.
- `customer_io_track_run_batch` takes up to 500 KB, with each operation at most 32 KB. A 207 response lists the operations that failed; the rest were applied.
- `customer_io_track_merge_people`, `delete_person` and `suppress_person` cannot be undone, and entity or batch operations can delete too.

A success response means Customer.io accepted the write; processing can finish later. A write whose connection drops or times out is not retried, because a repeated event is recorded twice. A Play can still resend after a provider 500, 502 or 503 error; set `retry: { maximumAttempts: 1 }` to prevent that.
