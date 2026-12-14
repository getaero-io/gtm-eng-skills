# Emailchaser workflow

Connect an API key from the customer's Emailchaser workspace. Read-only keys can list campaigns, leads, conversations and replies. Lead writes require a read_write key.

Find a campaign with emailchaser_list_campaigns, then call emailchaser_upsert_leads with campaignId at the request top level and a leads array. This implements Clay's Add Leads To Your Emailchaser Campaign action. It creates or updates workspace leads matched by email and can add them to an existing campaign. Each request accepts 1–1000 leads; one invalid email rejects the whole batch.

Omitted, null or empty named fields in bulk uploads preserve existing values. customVariables with entries replaces the whole map. middleName only applies on creation. Use emailchaser_update_lead with an empty string to clear a named field or customVariables: {} to clear all merge tags. Existing scheduled emails still target their original address after an address change.

Adding leads to a running or paused campaign can build outgoing emails and cause real delivery under that campaign's schedule. A running or paused campaign without a sender saves the leads but can return an error and builds no emails. Inspect that error, attach a sender in Emailchaser, and explicitly resend the request. Do not assume a non-2xx response means nothing changed. This connector does not automatically retry ambiguous writes, launch campaigns, attach mailboxes, purchase credits, or place mailbox/domain orders.

List endpoints return one page (page and limit; maximum limit 200). Follow hasMore by incrementing page. Conversation returns the full chronological thread. Replies are read-only and may have a null responseCategory while categorization is pending or a null campaignId for standalone mail.
