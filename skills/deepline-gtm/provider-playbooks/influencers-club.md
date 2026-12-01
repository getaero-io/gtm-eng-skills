# Influencers.club

Read creator profiles, contacts, audience analytics and public post content.
All tools are synchronous reads. They do not create subscriptions or campaigns.

- Discovery requires a platform, `paging` with zero-based `page` and `limit`, and platform-specific `filters`. Similar creators accepts a seed `filter_key`, `filter_value` and paging.
- Use dictionary tools for valid locations, niches, interests and brand filters.
- `exclude_handles` accepts explicit handles. Stored exclusion list IDs, default lists and all-list exclusions are unavailable.
- Profile enrichment returns the requested platform. Full enrichment adds analytics and connected data. Email lookup returns one associated profile, choosing the largest following.
- Creator posts returns `items`, `more_available` and `next_token`; send that cursor as `pagination_token` for the next page.
- Post details uses `content_type` to choose data, comments, transcript or audio according to the platform. A transcript string is nested under `result.transcript`; the response itself remains an object.
- Account administration, saved lists, bulk jobs and ongoing creator monitoring are unavailable.

If Discovery returns a fair-use limit with only an `error` field and no retry delay, do not retry it on a timer; the account limit resets at renewal. Ordinary throttles and daily limits provide a retry delay.
