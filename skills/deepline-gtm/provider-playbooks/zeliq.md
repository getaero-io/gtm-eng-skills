# Zeliq

Connect your own Zeliq API key. Launch email enrichment using a LinkedIn URL or first name, last name and company (name or domain). Launch phone enrichment using a work email or LinkedIn URL. Both operations require an HTTP callback URL controlled by the caller. `callbackUrl` is an accepted alias of `callback_url`.

Zeliq delivers enrichment results by POST to that callback URL. The published API has no poll or result endpoint. A successful tool submission does not prove enrichment has finished. Deepline does not receive, authenticate or wait for that callback. Do not use these operations as immediate email/phone waterfall results; process the eventual callback in your own workflow. Retrying an ambiguous submission can spend customer credits again.

Deepline requires your customer credential and does not bill Zeliq provider usage. Provider account limits remain in force; the integration applies the published Basic limits conservatively to each connected key.
