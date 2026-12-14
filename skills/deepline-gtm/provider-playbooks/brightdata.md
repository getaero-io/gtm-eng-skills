# Bright Data Scraper Studio

Use your Bright Data API key and collectors. List collectors to find a collector ID, then start one realtime job with `collector` and `input`. `input` is the complete JSON body defined by your collector. Its fields stay separate from the API's query parameters.

Keep the returned `response_id` and call `brightdata_get_realtime_result` with that ID. An HTTP 202 means the scrape is still running. The optional `timeout` is a string from `25s` to `50s` for long polling. Results expire after seven days.

The result preserves the collector-defined JSON: legacy collectors can return an object, while newer collectors can return an array. Inspect your collector's schema instead of assuming contact or company fields.

Starting a job may incur charges on your Bright Data account. This integration is BYOK. Deepline does not provide a shared collector account or managed billing. Do not resubmit a launch merely because an accepted job is still running.
