# Logo.dev

Connect your own secret API key from https://www.logo.dev/dashboard/api-keys.
Publishable keys do not authenticate the JSON API.

Search company names for candidate domains and logo URLs. Search URLs contain
your account's publishable key. Use exactly one domain, ticker, isin, crypto,
or name for brand, logo, and brandmark lookups; merchant lookup is not enabled.
Brand ids come from an earlier brand response, not a search result.

Brand lookups may automatically subscribe your account to updates when your
account has webhooks enabled. Set nosubscribe to the string "true" to skip this.
A lookup can initiate indexing and return running with the provider's original
pending response. Retry the same tool with the same payload after 30 seconds;
stop after metadata.pending.expires_in_seconds. There is no separate status tool.

Logo and brandmark endpoints return JSON download URLs, not image bytes.
Download before expires_at; do not construct a CDN URL using a secret key.
The binary Logo CDN, webhook administration, subscriptions, flags, account
administration, and private-beta transaction enrichment are outside these tools.

Official API reference: https://www.logo.dev/docs/introduction
