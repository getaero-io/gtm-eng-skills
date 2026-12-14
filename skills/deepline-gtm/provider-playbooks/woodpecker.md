Connect your Woodpecker API key from an account with the API keys & integrations add-on.

- Use `woodpecker_save_campaign_prospect` with the campaign ID and one prospect email. Confirm the target campaign and contact before enrollment. Woodpecker can send outreach according to the campaign schedule.
- Omit `update` to add without changing existing prospect data. Set `update: true` to upsert, which can also add and enroll a new prospect.
- In add mode, `prospect_campaign: DUPLICATE` means the prospect was already enrolled and remains unchanged. With update enabled, the marker identifies a prospect that already belonged to the campaign.
- If a write is unconfirmed, check the campaign before attempting it again.
