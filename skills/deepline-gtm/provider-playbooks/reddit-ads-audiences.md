# Reddit Ads Audiences

Use these tools to upload customer lists to Reddit Ads.

- Reddit matches on email only. Deepline trims, lowercases and SHA-256 hashes each email before upload; a pre-hashed `email_sha256` is sent as is. Rows without an email are reported as invalid.
- `sync_audience_members` adds people (`mode: "append"`) or removes them (`mode: "remove"`). Reddit has no replace, so to start over, create a new audience.
- Processing is asynchronous: size updates take up to about 4 hours and full processing up to 36 hours. Check `get_audience_status` again hours after an upload, not every few minutes.
- Act on `match_state`, which Deepline derives from Reddit's fields: `matching` (still processing), `ready` (targetable), `too_small` (fewer than 1,000 matched after the window), `failed`, `expired` or `deleted`. `match_state_detail` says why and when to look again.
- Right after an upload Reddit often reports `NOT_ENOUGH_MATCHES_ERROR` or `INVALID` with a 0-0 size. That means not matched yet, not a failed upload; Deepline reports it as `matching` until 48 hours after the list's last change (`modified_at`, or `created_at` for a new list), and as `unknown` for an older list without a usable `modified_at`.
- An audience is usable for targeting once `size_range_upper` reaches 1,000 and `status` is `VALID`.
- Reddit reports a matched-size range (`size_range_lower`, `size_range_upper`), never an exact count or match rate.
- Only ad accounts owned by a business the connected Reddit user belongs to are available. Reddit does not list accounts shared in from another business, so those cannot be used.
- Lists expire one year after their last update. Deleting a list does not stop ad groups that already use it.
