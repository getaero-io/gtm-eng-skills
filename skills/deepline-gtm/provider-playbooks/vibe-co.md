# Vibe.co

Connect the client ID and secret from a Client credentials app in your Vibe account. Enable `audiences:read` to list audiences, read status, and get sizing. Add `audiences:write` to start a file-backed sync.

Use `vibe_co_list_audiences` with your advertiser ID to find the existing audience. Obtain the Vibe CSV upload authorization and complete the upload outside Deepline. Pass only the resulting Vibe file ID to `vibe_co_start_audience_file_sync`. Use one opaque idempotency key per logical sync and reuse that key for retries of the same file and audience.

A sync can update the audience's membership. `BUILDING` and `UPDATING` mean it is pending. Use `vibe_co_get_audience_sync` with the audience and sync IDs to check its state. `READY` means processing finished. Audience sizing reports matched reach and counts from Vibe's latest snapshot. The sync does not launch a campaign.
