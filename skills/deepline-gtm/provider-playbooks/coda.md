# Coda

Connect your own Coda API token. Coda is now Superhuman Docs; tokens keep the document, table and read/write restrictions you selected when creating them. Use `coda_whoami` to inspect the connected account and token scope.

Find document IDs with `coda_list_docs`, then table and column IDs with `coda_list_tables` and `coda_list_columns`. Stable IDs are preferred to names. `coda_get_doc` reads metadata; `coda_list_page_content` reads page content. List endpoints return `items` and optional `nextPageToken`. Pass that token as `pageToken` for the next page; other filters are ignored when a page token is supplied. API snapshots can lag recent edits.

Row reads preserve column-keyed `values`. Choose `simpleWithArrays` to preserve array cells, or `rich` for JSON-LD currency, person, image, hyperlink and row-reference values. The default `simple` format returns array cells as comma-delimited strings.

`coda_upsert_rows` inserts into base tables, or updates every matching row when key columns are supplied. It does not insert into views. `coda_update_row` changes one row’s cells; `coda_delete_row` removes one row. Using a row name can affect an arbitrary matching row, so use IDs. Writes require a token with write access and may trigger document formulas or automations.

Row writes return HTTP 202 acknowledgments containing a `requestId`, not proof of completion. Poll `coda_get_mutation_status`: `completed: false` is pending; `completed: true` is completed, possibly with a `warning` that must be retained. The declared lifecycle polls this endpoint and returns its raw completion response, without inventing final row data. The original acknowledgment remains the launch result. Query status soon after launch; retention beyond one day is not guaranteed. The API documents no mutation cancellation operation; cancellation is unavailable. Do not resubmit an insert merely because it remains pending.
