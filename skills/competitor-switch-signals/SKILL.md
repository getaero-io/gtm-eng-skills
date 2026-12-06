---
name: competitor-switch-signals
description: |
  Find public Reddit, Hacker News, Stack Overflow, X and Threads posts where
  people ask for an alternative to a competitor, complain about it, or say they
  are switching, then qualify each post and write a reviewed signals CSV that
  deepline-gtm can enrich. Calls Groundsocial through Deepline's
  generic_http_request tool.

  Triggers:
  - "find people on Reddit looking for an alternative to Apollo"
  - "who is complaining about ZoomInfo pricing this month"
  - "build a competitor displacement signal list from Reddit and Hacker News"

  Requires: Deepline CLI - https://code.deepline.com (plus a Groundsocial API key from https://groundsocial.dev/app/sign-in)
---

# Competitor Switch Signals (Groundsocial + Deepline)

Public threads where someone asks "what should I use instead of X?" are some of the clearest buying signals in GTM. This skill searches them across Reddit, Hacker News, Stack Overflow, X and Threads, keeps only posts with real switching or buying intent, and writes a signals CSV with the source link for every row.

It reads public posts only. It does not post, vote or message, and it does not try to identify anonymous authors. Company and contact enrichment happens afterwards in `deepline-gtm`, only for rows where the post itself names a company or links a website.

## Prerequisites

1. **Deepline CLI:** install and authenticate via [code.deepline.com](https://code.deepline.com):
   ```bash
   npm install -g deepline@latest
   deepline auth register
   ```
2. **Groundsocial API key (`GROUNDSOCIAL_API_KEY`):** sign up at [groundsocial.dev/app/sign-in](https://groundsocial.dev/app/sign-in) (100 free credits, no card). Prices for every endpoint: `GET https://api.groundsocial.dev/v1/platforms` (free, no key). Agent reference: [groundsocial.dev/llms.txt](https://groundsocial.dev/llms.txt).

## Input and Output Columns

### Input (`competitors.csv`)
- **Required:** `competitor` (product name as people write it, for example `Apollo` or `ZoomInfo`)
- **Optional:** `category` (for example `sales intelligence`), `subreddits` (semicolon-separated, for example `sales;salesops;coldemail`), `lookback_days` (default 90)

### Output (`competitor-switch-signals.csv`)
- `competitor`, `platform`, `post_url`, `title`, `snippet`, `author`, `created_at`, `comments`, `intent` (`switching`, `evaluating`, `complaint`), `named_company`, `named_domain`, `reviewer_note`

## Credit Costs (check before paid steps)

Groundsocial bills credits ($10 = 10,000 credits). Failed calls are not charged. Every response carries `x-credits-charged` and `x-credits-remaining` headers.

- `GET /v1/utility/estimate`: 0 credits
- `GET /v1/search/forums` (Reddit + Hacker News + Stack Overflow together): metered, at most 10 credits
- `GET /v1/reddit/search/posts`: 2 credits per page (up to 100 posts)
- `GET /v1/threads/search/posts`: 1 credit
- `GET /v1/x/search/tweets`: 10 credits (beta; on `503` or `504` retry later, nothing is charged)

## Workflow

### Step 1: Estimate the run for free

```bash
deepline tools execute generic_http_request --payload '{
  "method": "GET",
  "url": "https://api.groundsocial.dev/v1/utility/estimate",
  "headers": { "Authorization": "Bearer '"$GROUNDSOCIAL_API_KEY"'" },
  "query": { "plan": "search.forums.get:1,reddit.search.posts:3,threads.search.posts:1" }
}'
```

Multiply `total_credits` by the number of competitor rows and confirm with the user before Step 3.

### Step 2: Pilot one competitor (`--rows 0:1`)

```bash
# 1. Inspect the pilot row
deepline csv show competitors.csv --rows 0:1 --format table

# 2. One forum search for row 0 (Reddit + Hacker News + Stack Overflow, newest first)
deepline tools execute generic_http_request --payload '{
  "method": "GET",
  "url": "https://api.groundsocial.dev/v1/search/forums",
  "headers": { "Authorization": "Bearer '"$GROUNDSOCIAL_API_KEY"'" },
  "query": { "query": "zoominfo alternative", "sort": "date", "lookback_days": "90", "comments": "1" }
}'
```

The Groundsocial body is in the tool result's `data` field: `results[]` with `platform`, `url`, `title`, `text`, `author`, `created_at`, `comments`, `top_comments`, plus `legs[]` (credits per platform). Show the user the five most relevant rows and the credits charged before continuing.

### Step 3: Run the searches per competitor

For each row, run these queries. Keep the phrasing people actually use:

- Forums: `"<competitor> alternative"`, `"switching from <competitor>"`, `"<competitor> pricing"`
- Subreddit-scoped Reddit search, exact phrase, for each entry in `subreddits`:
  ```bash
  deepline tools execute generic_http_request --payload '{
    "method": "GET",
    "url": "https://api.groundsocial.dev/v1/reddit/search/posts",
    "headers": { "Authorization": "Bearer '"$GROUNDSOCIAL_API_KEY"'" },
    "query": { "q": "zoominfo", "subreddit": "sales", "sort": "new", "limit": "50" }
  }'
  ```
  The body is Reddit's own Listing: posts are in `data.children[].data` (`title`, `selftext`, `permalink`, `created_utc`, `num_comments`). Add `"match": "exact"` to keep only posts containing the phrase.
- Optional: Threads (`/v1/threads/search/posts`, `"q": "<competitor> alternative", "sort": "recent"`) and X (`/v1/x/search/tweets`, `"q": "<competitor> (alternative OR switching OR cancel) -is:retweet"`, `"since": "YYYY-MM-DD"`).

### Step 4: Qualify before writing rows

Search results are noisy: a product name can be a common word, and vendors post their own "X alternatives" listicles. For every candidate post:

1. Keep it only if the author is a buyer or user: asking for a recommendation, describing a problem with the competitor, or saying they are leaving it. Drop vendor promotion, listicles, job posts and unrelated uses of the name.
2. Set `intent` to `switching`, `evaluating` or `complaint`.
3. Fill `named_company` and `named_domain` only when the post or its linked page states them. Leave them empty otherwise; do not guess an identity for anonymous accounts.
4. Deduplicate by `post_url` and write `competitor-switch-signals.csv`.

Show the user the qualified count per competitor and per platform, with five example rows, before any enrichment.

### Step 5: Hand off to deepline-gtm

Rows with a `named_domain` can go to `deepline-gtm` for company enrichment, ICP scoring and contact finding. Use the post as the personalization source (what they asked, which competitor, the link) and keep it factual. Rows without a company stay as market research: recurring complaints per competitor are useful for messaging and battlecards.

## Optional MCP Path

Agents that support Streamable HTTP MCP can also connect Groundsocial directly alongside the Deepline CLI:

```bash
claude mcp add --transport http groundsocial https://api.groundsocial.dev/mcp --header "Authorization: Bearer $GROUNDSOCIAL_API_KEY"
```
