# Unipile v2

Read-only tools for the workspace's own Unipile v2 account (customer key).
Deepline adds no charge.

## v1 or v2?

Unipile v1 and v2 are separate products with separate keys and ids. Use the
version the workspace has connected:

- `unipile_v2_*`: an Account API key from dashboardv2.unipile.com, no DSN.
- `unipile_*`: a v1 key plus a DSN. v1 also has the write tools (send a message
  or email, invitations, posts, webhooks); v2 tools here only read.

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
