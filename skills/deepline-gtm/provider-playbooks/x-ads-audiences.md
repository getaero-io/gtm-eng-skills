# X Ads Audiences

Use these tools to upload customer lists to X (Twitter) Ads custom audiences.

- Deepline matches on email, X username and X user id. It trims, lowercases and SHA-256 hashes each `email`, sends a pre-hashed `email_sha256` as is, hashes `x_handle` (a username, `@username` or `x.com` profile URL) lowercased without the `@`, and hashes `x_user_id` (digits) as given. A row with several of them is sent as one person. Rows with none of them, or with a malformed email or username, are reported as invalid.
- `sync_audience_members` adds people (`mode: "append"`) or removes them (`mode: "remove"`). X has no replace: send removals for people who left, or create a new audience. X asks that you never re-send a full list as a refresh.
- X processes uploads in batches every few hours and recommends at most one add and one remove per audience in that window. Batch rows into one sync call rather than many small ones.
- Matching takes hours, up to about 48. Check `get_audience_status` again hours after an upload, not every few minutes, and never re-send the list because it is still processing.
- Act on `match_state`, which Deepline derives from X's fields: `matching` (`PROCESSING`), `ready` (targetable), `too_small` (the last published size is under 100; X keeps showing it while an update processes, for up to about 48 hours, so after adding people recheck before acting) or `deleted`. `match_state_detail` says why.
- A new audience reports `reasons_not_targetable: ["PROCESSING", "TOO_SMALL"]` and `audience_size: null`; it becomes targetable at 100 matched users active in the past 90 days. Audiences under 500 matches are hidden in the X Ads UI.
- Memberships expire 13 months after upload unless re-added.
- Audience names must be unique within an ad account.
