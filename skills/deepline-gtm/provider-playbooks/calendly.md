# Calendly

Connect your own scoped personal access token or OAuth access token. The token authorizes your Calendly user or organization; a shared platform key cannot access that scheduling data. OAuth refresh is not implemented, so replace an expired or revoked access token.

Start with Get Current User to find the user URI and current organization URI. List Event Types requires a user URI or organization URI. Lists return one page; pass pagination.next_page_token as page_token to request another page. The connector never follows next_page URLs automatically. Event and invitee lookup fields named uuid take the final URI segment, while user, organization, group, owner and event_type filters take complete provider resource URIs.

Read booked meetings and invitees, including answers and customer payment details. Organization-wide and group queries require the Calendly role and scopes documented by the provider. Availability requires future start_time and end_time, ordered and no more than 31 days apart. The provider enforces future dates. No availability pagination is provided.

Create Scheduling Link creates a single-use booking URL for an existing event type. Pass numeric max_event_count: 1, owner_type: EventType and the event type URI as owner. It creates a link; it does not book a meeting or send a message. Repeating an independent create call can create another link.

Required scopes are users:read, event_types:read, scheduled_events:read, availability:read and scheduling_links:write for the corresponding actions. Your provider account plan, scopes, role and permissions still apply. Every exposed action requires BYOK and is no-bill in Deepline.

This is a REST connector. Clay's Calendly page labels its integration Webhook and lists no actions. This connector does not implement that webhook trigger or a Deepline Monitor. It also excludes direct meeting booking, meeting cancellation, contacts, notetaker, organization administration and compliance deletion.
