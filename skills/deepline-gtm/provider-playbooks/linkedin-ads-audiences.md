# LinkedIn Ads Audiences

Use these tools for LinkedIn Matched Audiences list-upload workflows.

- A LinkedIn `LIST_UPLOAD` segment holds one list. Each sync replaces it: send the full audience every time, never only new rows. Keep the same `audience_id` for daily refreshes, so campaigns keep targeting it.
- Run one sync per audience at a time. A sync that loses to another sync attaching a list fails with `LINKEDIN_AUDIENCE_LIST_ALREADY_ATTACHED`; rerun it once the other one finishes. Do not retry it on a timer.
- Choose `audience_kind: "contacts"` for hashed-email or people-match lists and `audience_kind: "companies"` for account lists.
- LinkedIn rejects a contact list upload with fewer than 300 valid rows; Deepline fails such a sync before any write. Contact lists work best at 10,000+ rows. Company lists work best at 1,000+ companies.
- A contact row needs a SHA256 email or both first and last name; country, company and title improve the match.
- After creating a list-upload segment, LinkedIn recommends a short delay before attaching the uploaded CSV.
- Monitor `destination_status` on the returned audience object and expect long processing times.

Use `linkedin_ads_audiences_send_conversion_events` for server-side conversion tracking (LinkedIn Conversions API).

- Find the rule first with `linkedin_ads_audiences_list_conversion_rules`. Only a rule with `enabled: true` and `conversion_method: "CONVERSIONS_API"` accepts events, and it must be associated with campaigns for conversions to be attributed.
- `conversionHappenedAt` is the real occurrence time in epoch milliseconds, within the past 90 days. Never send seconds, upload time or retry time.
- Give every event a stable `eventId` and reuse it, with the same `conversionHappenedAt`, on every retry.
- Send all identifiers you have. A raw email under `SHA256_EMAIL` is hashed before it leaves Deepline. The `li_fat_id` click id goes under `LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID`.
- A success means LinkedIn received the events. It does not confirm a match or attribution.
- Sending needs the `rw_conversions` scope. A connection made before Deepline requested it must reconnect.
