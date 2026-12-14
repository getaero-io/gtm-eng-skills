<!-- skill-tool-field: zeer_b2b_ -- Prefix of returned Zeer topic IDs, not a tool ID. -->

# Zeer workflow

Zeer finds people whose recent professional activity relates to a B2B topic. It starts from topics and companies, not from a person: you cannot look up a named person or an email.

1. Topics. Call `zeer_recommend_topics` with the website domain of the company whose product you are selling. It returns category topic IDs that start with `zeer_b2b_`. Free.
2. Query. Call zeer_create_intent_query with filters.topic_ids. Narrow it with filters.company_domains (up to 1,000 target accounts), exclude_company_domains, seniorities, job_title_contains_any or countries. It returns a query_id and match_count. Free. If truncated is true, raise max_matches or narrow the filters.
3. Matches. Call zeer_list_intent_matches with the query_id and keep passing next_cursor as cursor until it is null. Each match is one person for one topic, shown only as company domain, seniority band and dates. Free. Seniority is often null; filter on it in the query if it matters.
4. Records. Call zeer_retrieve_intent_records with the query_id and the match_ids you chose (up to 100). This is the only step that is billed: per record returned, and nothing for people who come back unavailable. Set max_credits to the number of records the user agreed to pay for. Matches expire 7 days after the query was created.

These four steps, the matching get tools and zeer_validate_domains work without a Zeer key. If the workspace has connected its own Zeer key, every Zeer tool uses that account instead and retrievals spend its Zeer credits, not the Deepline balance.

A record has the person's name, job title and LinkedIn URL, the company, and a short activity summary. It has no email or phone: pass the LinkedIn URL to an email or phone finder next.

Read activity.summary and context before treating a record as buying intent. Many records are "recorded web activity" on a topic with no stated buying request, and the person's role may be unrelated to the purchase.

Narrowing a query: `industry_contains_any` and `company_employee_ranges` (1-10, 11-50, 51-200, 201-1000, 1001-5000, 5001+) cut out companies that are too big or off-industry. Title filters are plain substrings, so a short value matches inside longer words: "cto" also matches "director". Use "chief technology" instead. `selection_mode: "evidence_first"` asks Zeer to put people with a real post or request ahead of plain web activity, but Zeer may answer 503 quality_source_unavailable when it has not prepared that ordering; run the query again without it.

## Target-account lists

Company lists need the workspace's own Zeer API key; without one, pass up to 1,000 domains in filters.company_domains instead. For more than 1,000 accounts, or a list you reuse, keep it in a company list:

1. `zeer_create_company_list` with a name. It returns a list_id and starts empty.
2. `zeer_replace_company_list_members` with the list_id, the list's current `revision` (0 for a new list, otherwise active_revision from `zeer_get_company_list`) and every domain the list should hold. It replaces the whole list: domains you leave out are removed.
3. Pass the list_id in `filters.company_list_ids` or `filters.exclude_company_list_ids` on a query or subscription. Keep customers and competitors in an exclude list.

## New matches as they appear

A subscription has Zeer push newly matching people after each daily publication, instead of you running a query again. Webhook endpoints and subscriptions need the workspace's own Zeer API key.

1. `zeer_create_webhook_endpoint` with a public https URL the user controls. It returns the signing secret once: give it to the user to store. It only runs as a direct call, not inside a Play. Deepline does not receive Zeer webhooks.
2. `zeer_test_webhook_endpoint` to confirm the URL answers.
3. `zeer_create_intent_subscription` with the webhook_endpoint_id, a client_reference and the same filters a query takes. Add `backfill` to also get up to 30 days of earlier matches on the first run.

Each event carries a query_id and anonymous matches; buy the ones worth it with `zeer_retrieve_intent_records`. Pause a subscription with `zeer_update_intent_subscription` and status paused. Delete tools cannot be undone, so only call them when the user asked; an endpoint cannot be deleted while a subscription still uses it.

One malformed domain fails the whole query with invalid_domain and Zeer does not say which one. Run zeer_validate_domains first, or strip URL paths, ports and spaces.

Topic recommendations, queries and retrievals are jobs that finish in seconds. Inside a Play the three start tools wait and return the finished job. A direct call can return the accepted job with `status` queued or running: read it with the matching get tool (`zeer_get_topic_recommendation`, `zeer_get_intent_query`, `zeer_get_intent_retrieval`) and the returned id until `status` is completed or failed. Never call the start tool again to check on a job; that saves a second query or buys again.
