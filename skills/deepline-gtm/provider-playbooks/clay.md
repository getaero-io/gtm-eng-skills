# Clay

Use Clay only with the workspace's own API key, created in Clay under API and CLI → API keys or with `clay api-keys create`. The `clay login` CLI credential does not work for the API. Start with `clay_get_public_api_me` to confirm the user and workspace. For search, read `clay_query_mode_reference`, create the search with `clay_create_query_mode`, then page with `clay_run_query_mode`. Clay has deprecated filters mode: use `clay_fields` and `clay_create_filters` only for an existing filters-mode search, and page those with `clay_run`.

Routine runs are asynchronous. Call `clay_run_routine`, then poll `clay_get_run_results` with the returned `routine_run_id`. For large JSONL inputs, first request an upload URL, upload the file directly to that URL, start the batch with `clay_start_routine_run_batch`, and poll `clay_get_routine_run_batch_results`.

`clay_query` reads existing Clay table data and is available only on eligible enterprise Clay plans. Deepline does not bill for Clay usage; Clay account limits and charges still apply.

`clay_get_credit_balance` reads the workspace credit balance and does not consume credits. `clay_query_audit_logs` works only for workspace admins with audit logs enabled; send the same `filter` with every cursor page. `clay_run_query` and `clay_query_reference` are beta: read the reference for the workflow-run query grammar first, and expect a few seconds of replication lag.

`clay_privacy_delete_people` permanently deletes matching people from Clay Audiences and cannot be undone. Run it with `dry_run: true` first, confirm the `matched_count` with the user, then run it without `dry_run` and poll `clay_get_privacy_delete_status` with the returned `job_id`.
