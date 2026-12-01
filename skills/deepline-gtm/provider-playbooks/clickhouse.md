# ClickHouse Cloud

Use this provider only with the workspace's own ClickHouse credentials. Configure them in [Dashboard > Integrations](https://code.deepline.com/dashboard/integrations), not as Play secrets. The ClickHouse connection holds two credential kinds; save either or both:

- **Cloud API key** (`api_key`, `api_secret`): the ClickHouse Cloud API Key ID and key secret. It runs the Admin API actions and saved Query Endpoints.
- **SQL interface user** (`sql_host`, `sql_user`, `sql_password`, optional `sql_database`): the HTTPS URL of the ClickHouse service (such as `https://abc123.us-east-1.aws.clickhouse.cloud:8443`; port 8443 when none is given), a database user, its password, and an optional default database. It runs `clickhouse_run_query`. A Cloud API key cannot run SQL, and a database user cannot call the Admin API.

An org admin can also call `POST /api/v2/integrations/connect` with `provider: "clickhouse"` and `credentials` holding either kind, for example `{ "sql_host": "https://<service-host>:8443", "sql_user": "<user>", "sql_password": "<password>" }`. A later call adds fields to the saved connection rather than replacing it. The SQL service URL must be `https://`, a public host, and not a Deepline host. Start with list or get operations to discover organization and service IDs.

## Raw SQL: `clickhouse_run_query`

Runs one SQL statement over the ClickHouse HTTP interface with the saved database user. Pass values only in `parameters` for ClickHouse `{name:Type}` placeholders (`WHERE id = {id:UInt64}` with `parameters: { "id": 42 }`); Deepline sends them as `param_<name>` URL parameters and never writes them into the SQL. Do not add a `FORMAT` clause to a read.

- **Reads** are `SELECT` or `WITH` without a write clause, `SHOW`, `DESCRIBE`/`DESC`, `EXPLAIN`, and `EXISTS`. They return up to `rowLimit` rows (default 5,000, max 100,000); `data.limited` is true when there were more.
- **Writes** are every other statement, including anything Deepline cannot classify: `INSERT`, `CREATE`, `ALTER`, `DELETE`, `UPDATE`, `DROP`, `TRUNCATE`, `OPTIMIZE`, `SYSTEM`. The database user's grants are the access-control boundary; connect a read-only user when writes must be prohibited.

Deepline runs the action as a fenced write. Each call runs once for its run: a separate call or run never reuses an earlier result unless the Play sets `staleAfterSeconds`, and a call whose outcome is unknown after it was sent (a timeout, a lost response or a ClickHouse 5xx) is never resent automatically. It fails with an unknown outcome instead.

### Exactly-once inserts

For an `INSERT`, Deepline sets `insert_deduplication_token` to a value derived from the call's durable idempotency key, plus `insert_deduplicate=1` and `async_insert_deduplicate=1`. In a Play, the key is the same for every retry or replay of the same call within a run and different for another call or run, so ClickHouse drops a second copy of the same call's insert but keeps the same rows inserted by a different call. The result's `data.insertDeduplication` says which applied:

- `source: "deepline"` with the token that was sent.
- `source: "statement"`: the statement's own `SETTINGS insert_deduplication_token = ...` wins. Deepline sends no token then. ClickHouse also gives a statement's `SETTINGS` precedence over URL settings, and Deepline never overrides `insert_deduplicate` or `async_insert_deduplicate` the statement sets. Never make your own token a constant: every later insert with the same token is silently dropped.
- `source: "none"`: no durable key exists (a direct API or CLI call outside a Play), so ClickHouse's default deduplication applies.

Token deduplication has limits. It needs `insert_deduplicate=1` and a MergeTree-family table. SharedMergeTree (the ClickHouse Cloud default) and Replicated\*MergeTree tables keep tokens within `replicated_deduplication_window` and `replicated_deduplication_window_seconds`; a retry after the window inserts again. A non-replicated MergeTree table deduplicates only when `non_replicated_deduplication_window` is above 0. Async inserts (`async_insert=1`) need `async_insert_deduplicate=1`, which Deepline sets unless the statement sets it. `UPDATE`, `DELETE` and `ALTER` are never deduplicated, so check the table before running one of those again after an unknown outcome.

## Saved Query Endpoints

Call `clickhouse_query_endpoint_run_get` for simple scalar variables or `clickhouse_query_endpoint_run_post` for complex variables. These actions execute SQL saved in a ClickHouse Query Endpoint with the Cloud API key. The selected database role controls the endpoint's data access.

Deepline treats both Query Endpoint run actions as writes, because Deepline cannot see the saved SQL and it may insert or change data. They follow the same fenced, never-resent contract as `clickhouse_run_query`.

A Query Endpoint call cannot pass per-request ClickHouse settings, so make the saved SQL itself safe to repeat, or use `clickhouse_run_query`, which sets the deduplication token for you. Options: insert with `INSERT ... SELECT ... WHERE NOT EXISTS` on a source key, write to a `ReplacingMergeTree` table keyed by the source ID, or put a non-constant `insert_deduplication_token` in the saved query's `SETTINGS` clause. Before relying on a token taken from a query variable, verify the endpoint substitutes it.

Treat writes with care. Service, backup, API-key, member, ClickPipe, ClickStack, and Postgres operations can change or delete customer resources. Use a least-privilege API key: ClickHouse developer keys are read-only for assigned services, while admin keys can make changes.
