# Fullstory sessions and summaries

Connect your own Fullstory API key from Settings → Integrations → API Keys.
The connected account controls available sessions, permissions and features.
The current Fullstory authentication guide allows Standard keys for these
session and profile operations. Fullstory routes both US and EU accounts through
the same API origin using the key's data-center prefix.

Use `fullstory_list_sessions` with a user UID or email to find replay URLs and
session IDs. Supplying both returns the union of their matches. Alternatively,
use `session_uid` alone for a customer-defined session identifier; it cannot be
combined with UID or email. This endpoint returns one page, without pagination.

Pass the returned session ID unchanged. The transport encodes its colon in the
URL path. Generate a summary using a saved profile, or use the overrides action
for an ad-hoc prompt. Summary responses preserve both plain `summary` text and
structured `response` objects when configured. Context generation returns
structured session data for analysis by your own model. These operations return
their final result directly; there is no job to poll.

Creating, updating or deleting a prompt profile changes saved Fullstory
configuration. Profile listing uses `page_token` when a continuation is
returned. Profile writes do not change the recorded session itself.

Persistent behavioral-event streams and webhook destinations are outside this
integration. Raw event retrieval is also unavailable because its published
success schema does not define a response contract. User/event ingestion,
batch imports, exports, privacy settings and Browser/Mobile APIs are separate
Fullstory API families and are outside this session workflow.
