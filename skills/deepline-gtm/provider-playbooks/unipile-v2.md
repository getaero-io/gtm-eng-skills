# Unipile v2

Tools for the workspace's own Unipile v2 account (customer key): read, and act
for the connected account (send messages and email, connection requests, posts,
comments, reactions, calendar events). Deepline adds no charge.

## v1 or v2?

Unipile v1 and v2 are separate products with separate keys and ids. Use the
version the workspace has connected:

- `unipile_v2_*`: an Account API key from dashboardv2.unipile.com, no DSN.
- `unipile_*`: a v1 key plus a DSN.

A workspace may connect both while it migrates. Ids do not carry over: v2
account ids start with `acc_`, and chat, message and email ids are the network's
own. `metadata.v1_account_id` on a v2 account gives its old v1 id.

## Start with the account

Run `unipile_v2_list_accounts`. Every other tool needs one `account_id`; v2 never
reads across accounts. `provider` says what the account can do: `linkedin`,
`whatsapp`, `telegram`, `instagram` and `facebook` have chats; `google`, `outlook`
and `imap` have email. Only `running` accounts are fully usable.

## Chats

LinkedIn cannot list chats across inboxes: `unipile_v2_list_chats` returns 501, and
retrying does not help. Run `unipile_v2_list_inboxes`, then
`unipile_v2_list_inbox_chats` with an id such as `CLASSIC_PRIMARY`.
`unipile_v2_list_chat_participants` is for group chats only.

## Paging

Responses hold items in `data`. If a response has `next_cursor`, send it as
`cursor` with no `offset` and no filters. Otherwise raise `offset` by `limit`, and
stop at an empty `data`. `unipile_v2_list_accounts` uses `offset` and `has_more`.
Leave `limit` at its default unless you need otherwise.

## Limits

v2 fetches from the network on demand and caches results, so reads can count
against the connected account. Unipile returns 429 to protect it: wait for
`retry-after`. `provider/too_many_requests` means the network itself refused, so
wait longer. For LinkedIn, keep to about 100 profile reads per account per day.

## Search

LinkedIn people, company, post and job search, Sales Navigator and Recruiter
search take filters in the body. Look up filter ids first with the matching
`*_search_parameters` tool. Searches count against the account's LinkedIn
limits; ask for a small `limit` first.

Webhook tools need a Service Key; an Account API key gets 403.

## Writes

Write tools act as the connected person: a message, email, invitation, post or
comment is real and public to its recipient. Confirm the account, the target and
the text with the user before each one. Deepline does not retry a write after an
ambiguous failure, and Unipile v2 takes no idempotency key, so never re-run a send
to check whether it went out: read the chat, sent folder or post instead.

- Start a conversation with `unipile_v2_start_chat` (users_ids from a profile);
  reply in an existing one with `unipile_v2_send_message`.
- Email: `unipile_v2_send_email`, or `unipile_v2_create_draft` then
  `unipile_v2_send_draft` when the user wants to review first.
- LinkedIn invitations: `unipile_v2_send_relation_request`.
- Tools marked destructive (delete, trash, remove) cannot be undone.

Pace LinkedIn writes: about 100 messages, 80-100 invitations and 100 posts,
comments or reactions per account per day, spread through the day. Unipile and
LinkedIn can restrict an account that goes faster.
