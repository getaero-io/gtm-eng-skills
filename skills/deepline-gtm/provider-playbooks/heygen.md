# HeyGen avatar videos

Connect your HeyGen API key. Avatar and voice reads use the connected account. Creating a video starts a paid render in that account; avoid submitting the same render again while it is processing.

Browse avatar groups and looks; use a look ID as `avatar_id`. Read the look to check `supported_api_engines`. Browse voices to select `voice_id`. This tool supports the avatar video variant. Create a video with `type: "avatar"`, `avatar_id`, and `script` (or the documented audio input). Creation returns `data.video_id` immediately. Poll `heygen_get_video` with `video_id` until `data.status` is `completed` or `failed`. Download `data.video_url` promptly; it expires. Read the video again to refresh its URL. For failures inspect `failure_code` and `failure_message`.

List operations return `data` arrays with `has_more` and `next_token`; pass the token to read the next page. Reads do not create or modify assets. Deepline does not bill these customer-key calls; HeyGen account charges and access restrictions still apply.
