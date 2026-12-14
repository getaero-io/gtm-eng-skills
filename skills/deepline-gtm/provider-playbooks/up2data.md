Connect your own [Up2Data API key](https://app.up2data.ai/app/api-keys). Requests use your Up2Data balance. [Up2Data can charge for empty results and unreachable targets](https://docs.up2data.ai/v1/guides/credits/).

Use standard LinkedIn search for ordinary filters. Choose Sales Navigator for a Sales Navigator URL or its advanced filters. The default people search uses Sales Navigator, while default company search uses standard LinkedIn. Set `max_results` explicitly on searches.

For large requests, submit up to 1,000 items with `up2data_batch_create`. Use the same `idempotency_key` when retrying the same submission. Keep the returned `data.job_id`. Read progress and accumulated results with `up2data_batch_get`, or pass `next_cursor` as `cursor` to page through `up2data_batch_results`. A finished batch can contain failed items. Check each item's status.
