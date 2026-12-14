# Bitly

Connect your own Bitly access token. A shared key cannot access your account's links or groups. All actions are BYOK and no-bill in Deepline. Bitly's subscription, API request quotas, link creation and redirect allowances still apply to your account.

List Groups to find a group guid, then List Group Bitlinks or Get Group Tags. Link identifiers use `domain/hash`, without an `https://` prefix. The connector sends one API request and never follows the pagination URL automatically. Use `pagination.search_after` as `search_after` for the next batch.

Shorten Link creates a simple link. Create Bitlink also supports title, tags and a `keyword` custom back-half. Provide exactly one of `long_url` for a new link or `bitlink_id` for an existing link. Use your authorized custom domain and group for branded links. Update Bitlink can change title, tags, archive status, expiration, routing and the destination. Setting `long_url` redirects the link and always charges a Bitly encode allowance. Mutations are not safe to repeat after an ambiguous outcome.

Get Clicks Summary requires `unit` and `units`; `units: -1` requests all units of time supported by your plan. The returned total remains in `total_clicks`. No custom scalar flattening, extra pagination calls, QR rendering, domain purchase, destructive deletion, webhook/monitor setup, bulk jobs, account administration or OAuth refresh is implemented.

Response fixtures are identified as official illustrative tutorial examples or explicitly synthetic schema-derived bodies. They are not authenticated captures. Some official API reference response snippets use invalid JSON/type placeholders; those snippets are retained verbatim as evidence and are never silently rewritten into claimed live responses.
