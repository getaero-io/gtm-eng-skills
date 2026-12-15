# Google Ads Audiences

Use these tools for Data Manager v1 audience lifecycle (Customer Match and other ingested user lists) and member uploads.

## Audience kinds and `upload_key_types`

Pick the right `upload_key_types` for the data you'll ingest:

- `CONTACT_ID` (default) — Customer Match by SHA-256 hashed email, phone, and/or address.
- `MOBILE_ID` — IDFA / AAID mobile advertising IDs. Requires `ingested_user_list_info.mobile_id_info.app_id` + `key_space` (`IOS` or `ANDROID`).
- `USER_ID` — first-party CRM user IDs.
- `PAIR_ID` — publisher/advertiser identity reconciliation IDs.
- `PSEUDONYMOUS_ID` — DMP-style pseudonymous IDs.

Lists can hold a single key type or a mix. For Customer Match (the common B2B path), use `CONTACT_ID`.

## Account types

This connector manages Google Ads accounts only. `account_type` and `login_account_type` accept only `GOOGLE_ADS`, which Data Manager v1 uses for both customer and manager accounts, and an `audience_id` resource name must be a Google Ads user list. Data Manager's other account types (Display & Video 360, data partners, Google Analytics, Ad Manager) are not supported.

## Lifecycle

- Pick the ad account first: call `google_ads_audiences_list_ad_accounts` and confirm the target by `name`. Only accounts with `enabled: true` can be targeted, and manager (MCC) accounts cannot receive uploads. Pass that row's `account_id` (and its `login_account_id` when set), or omit `account_id` to use `is_default`. Never copy an account id from old runs, files, or another workspace: it can belong to a customer.
- If discovery reports a missing Google Ads scope, the Data Manager connection can still run audience tools. Use an approved workspace default by omitting `account_id`. If the target is ambiguous, ask for the customer ID or have a workspace admin add it in Google Ads Audiences settings.
- Prefer `google_ads_audiences_create_audience` once per list, then reuse the returned audience ID.
- Use `google_ads_audiences_sync_audience_members` with `mode: "replace"` for full refreshes and `mode: "append"` for incremental adds. A replace sends the whole list in one call: it runs as one Google Ads offline user data job (remove all, then add), never as a separate clear followed by uploads.
- Include `login_account_id` when the OAuth user accesses the advertiser through a manager (MCC) account.
- Keep Google consent and terms-of-service state explicit. Deepline defaults `terms_of_service_accepted` to true for uploads.
- Treat returned `request_ids` as async upload receipts and poll `google_ads_audiences_get_audience_status` for downstream list health.
- `membership_life_span_days` is capped at 540 (Google's Customer Match maximum) and is sent as a Data Manager `membershipDuration` Duration string under the hood.
