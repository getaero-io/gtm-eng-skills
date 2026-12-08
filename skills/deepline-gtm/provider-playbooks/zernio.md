# Zernio

Zernio is one API over many social platforms. These tools run on the customer's own Zernio API key. The customer connects their social accounts in the Zernio dashboard; Deepline does not run any OAuth for Zernio.

Start with `zernio_list_accounts` to get account IDs and platforms. Use `zernio_list_profiles` only when the workspace has several brands or clients. Pass a `profileId` or `accountId` to narrow later calls.

For LinkedIn, use `zernio_get_linkedin_profile_analytics` for a personal account and `zernio_get_linkedin_page_analytics` for a company page. LinkedIn returns per-post metrics for a personal account only for posts that member authored. Page analytics need the connected member to be a page administrator. Use `zernio_get_post_analytics` with `platform=linkedin` for post-level metrics across accounts.

`zernio_create_post` posts publicly as the customer. Confirm content, target accounts and timing with the user before calling it. `scheduledFor` schedules the post, but a time in the past publishes it at once, so check the computed time. `publishNow` publishes at once. `isDraft` saves a draft and wins over the others; sending none of the three also saves a draft. A `publishNow` answer of HTTP 207 means only some platforms published: read each platform's status in the result before reporting success. Do not retry after an ambiguous failure: list recent posts first, since the post may already exist.

Deepline adds no charge for these tools. Zernio bills connected accounts and passes X API charges through to the customer. Reading X posts for analytics or lookups costs $0.005 per resource. Publishing to X costs $0.015 per request, or $0.20 if the post includes a URL.
