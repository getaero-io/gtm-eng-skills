# Microsoft Teams

Connect a current customer-owned Microsoft Graph OAuth access token for a work or school account. This connection uses the global `https://graph.microsoft.com/v1.0` service. Personal Microsoft accounts and national-cloud hosts are unavailable. Tokens expire: replace an expired token in the connection. This connection cannot refresh tokens or establish an OAuth grant.

Read chat details with `Chat.ReadBasic`, chat messages with `Chat.Read`, and channel messages/replies with `ChannelMessage.Read.All`. Permissions require the applicable customer consent and access to the requested resource. For ordinary sends, use delegated `ChatMessage.Send` for chats or delegated `ChannelMessage.Send` for channels and replies. Application migration permissions are not an ordinary-send credential.

Use list chats to find an existing chat ID. Team and channel IDs must already be known; this connection does not list teams or channels. Get chat reads metadata without messages. Channel message lists return root messages; list channel replies reads a thread. Get channel reply needs both the parent message ID and the reply ID (`chatMessage-id1`).

Collections return one page. `$top` is the only exposed query option and is at most 50. Preserve `@odata.nextLink` as an opaque provider continuation link. This initial connection cannot fetch that next page; do not treat the page as a complete collection. Arbitrary URLs, skip tokens, selections, expansions, filters, sorting and other query controls are rejected.

Send operations immediately post a message into the named existing chat, channel or thread. Supply `body` with `content` and `contentType` (`text` or `html`). Only the body is supported in this initial send scope. Attachments, mentions, hosted content, sender overrides, migration fields and other message fields are rejected. Creation returns Microsoft's accepted message object; it does not prove that recipients read it. Sends are side effects and do not have a supplied idempotency key: retrying an ambiguous send can duplicate the message. This connection does not create chats, schedule messages, migrate data or manage subscriptions.
