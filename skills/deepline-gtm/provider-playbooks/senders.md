# Senders workflow

Connect an API token from the customer's Senders account (Settings → API). Each token has its own permissions: a tool fails with 403 forbidden when its token lacks the scope (for example `leads:write` to add leads, `prospecting:run` to search, `webhooks:manage` for webhooks).

Read before you write. Use senders_list_campaigns or senders_list_lists to find ids, then senders_list_leads, senders_list_prospects or senders_list_replies. Lists page by cursor: keep passing next_cursor while has_more is true. To pick up only new replies later, call senders_list_replies with order asc and the saved next_cursor.

senders_add_campaign_leads sends real email: in an active campaign, everyone added gets their first email scheduled right away inside the sending window. Only call it when the user asked to add people to that campaign. Senders skips people who replied before, are already in a campaign, are suppressed, or have personal addresses, and lists each with a reason. senders_add_list_leads only adds to a list and sends nothing.

Finding new people spends the customer's Senders credits. senders_search_people returns people without emails; a page beyond the day's free page loads answers 402 confirm_required with the credits it would cost and a plain explanation in `why`. Show that to the user and resend with confirm true only if they agree. To get emails, pass contact_id values to senders_enrich_people (or senders_acquire_people to also add them to a list) with max_spend_credits set to the most the user agreed to spend. senders_quote_enrichment shows the cost and the remaining daily API spend cap for free. Contacts already bought or not found cost nothing. Send any not_processed contact_ids again.

Do Not Contact: senders_add_suppressions blocks addresses; senders_add_domain_blocks blocks whole company domains from prospecting. Removing an entry makes those people reachable again, so only do it on request.

Webhooks: senders_create_webhook and senders_rotate_webhook_secret return the signing secret once; give it to the user to store. Both refuse to run inside a Play (Play results redact secrets, so a Play would lose the only copy); call them directly. Deepline does not receive Senders webhooks.

Inside a Play, provider spend fields such as credits_charged are removed from results; read the outcome from people, failed, not_processed and stopped_because instead.
