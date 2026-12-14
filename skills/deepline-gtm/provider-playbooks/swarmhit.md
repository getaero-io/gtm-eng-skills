<!-- skill-tool-unavailable: swarmhit_create_mailbox_order -- Negative availability note: buying mailboxes charges the card on file, so the action is disabled. -->

<!-- skill-tool-unavailable: swarmhit_start_email_account_warmup -- Negative availability note: billed warmup charges the card on file, so the action is disabled. -->

# Swarmhit

Use only after the workspace connects its own Swarmhit API key
(`swh_live_...`, created on the Access tokens page in Swarmhit). Deepline does
not bill for Swarmhit usage.

- Keys are scoped to the workspace that created them. An organization key acts
  on the organization itself; Swarmhit's `X-Swarmhit-Workspace` header for
  targeting one of its workspaces is not exposed here, so connect a key created
  inside the workspace you want to act on.
- Reads (list, get, stats, reference data) are safe for inspection.
- These change the customer's outreach and need an explicit request: creating,
  updating, launching (`status: active`), duplicating, or deleting campaigns;
  adding, pausing, stopping, or removing leads; and anything under Direct
  Actions, which sends real LinkedIn connection requests, messages, InMails,
  profile visits, likes, comments, and emails from the customer's sender
  accounts.
- Database search, enrichment, and email or phone finders consume the
  workspace's Swarmhit AI credits per result found.
- Swarmhit's `Idempotency-Key` header is not a tool input. When an execution
  carries a provider idempotency key (Play tool calls do), Deepline sends a
  stable key, so a retried send replays the first response instead of sending
  twice. Treat a repeated one-off call as a second send.
- Buying domains and mailboxes (`swarmhit_create_mailbox_order`) and starting
  billed warmup (`swarmhit_start_email_account_warmup`) charge the card on
  file and are disabled. Price an order with `swarmhit_quote_mailbox_order`
  and buy it in the Swarmhit app.
- Lists page with `limit` (1 to 100) and `offset`; database searches page with
  a cursor.
