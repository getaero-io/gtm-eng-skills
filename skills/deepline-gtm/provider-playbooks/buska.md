# Buska

Search mentions with a keyword and one platform for raw social posts. Search
results have no AI qualification. Score content separately with your own Buska
account, whose team company description, ICPs and competitors affect the result.

Read your existing team pipeline with `buska_list_signals`. This operation does
not start a new scan. Use `limit` and `offset` for pages. Set `content=full` to
include `contentFull`; older signals and mention-only records may return null.
The content preview and complete text are distinct fields.

Both scoring and stored signals require your own Buska connection. Mention
search supports the platform credential or your own key. Platform availability
depends on your Buska plan. Repeating a successful request can charge again.
