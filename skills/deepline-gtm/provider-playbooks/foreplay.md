<!-- skill-tool-field: foreplay_url -- Ad response field linking the ad in Foreplay, not a tool ID. -->

# Foreplay

Connect your API key from https://app.foreplay.co/api-overview. These tools use your Foreplay account. Deepline does not bill for BYOK calls; your Foreplay plan and usage charges apply.

Discovery searches the ad and brand index. Swipe File, boards, Spyder watchlists, usage and Lens reports are scoped to the connected account. Spyder ranking and partner tools require the page to be tracked in that account. Use the published identifiers; public ad IDs and internal Foreplay IDs are separate inputs.

The GET operations read data. On brand-ad and analytics endpoints, `collect=true` or `force=true` can also trigger a best-effort background collection from Meta. The provider waits briefly and may return partial or empty data; these are not durable job-launch tools. Use normal reads first and explicitly choose collection only when needed.

Keep cursor pagination limits consistent. Boards with `folders=true` return a complete nested folder tree and ignore offset/limit. Media and transcript fields may be null, and carousel transcription can live inside each card. Preserve the returned wrappers, arrays and nulls. Use `foreplay_url` when linking a specific returned ad.

Use API data in accordance with https://www.foreplay.co/page/api-terms. Serve media from the returned URLs. The provider limits raw text/metadata retention to 30 days and restricts bulk export and direct API resale.
