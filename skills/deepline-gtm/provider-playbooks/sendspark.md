# Sendspark transcript reads

Connect a Sendspark workspace API key and user API secret. Both tools read existing video data; neither starts transcription nor creates personalized videos.

Use `sendspark_get_campaign_transcript_status` with `workspaceId` and `campaignId`. Status is `none`, `processing`, `ready`, or `failed`. When ready, use `sendspark_get_campaign_transcript` with the same identifiers to receive full text and timed segments as JSON.

A transcript read returns 404 when the campaign is inaccessible or the transcript is not ready. A 404 does not prove the campaign does not exist. Check status to distinguish transcript availability. Subtitle-file downloads are outside this tool surface.
