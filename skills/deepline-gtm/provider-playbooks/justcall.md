# JustCall Sales Dialer

Connect your own JustCall API key and secret from account APIs and Webhooks. API access requires an eligible plan and Sales Dialer permissions. Deepline does not supply a managed account.

List campaigns to obtain a numeric campaign ID. List campaign contacts to read one page, optionally filtering contact/progress status. Follow pagination by passing documented query fields yourself; returned links are data and are not fetched automatically.

Adding a contact requires campaign_id and exactly one of contact_id or phone_number. A new number creates a contact; supplying other details for an existing number can update it. Adding a contact can affect an active dialing campaign. Check membership before retrying an ambiguous write. This tool does not explicitly place a call or start a campaign.

Clay's export-contact workflow is covered by the add endpoint. Clay's incoming disposition/call workflow is a webhook trigger: REST contact listing is only a manual read, and this integration does not register that trigger or a Monitor.
