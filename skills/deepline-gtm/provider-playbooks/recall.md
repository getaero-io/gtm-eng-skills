# Recall.ai workflow

Connect an API key from the customer's Recall.ai workspace and the URL of the region it lives in (https://us-west-2.recall.ai, https://us-east-1.recall.ai, https://eu-central-1.recall.ai or https://ap-northeast-1.recall.ai). Regions are separate deployments: a key and every bot, recording and calendar exist only in their own region.

Record a meeting: recall_create_bot with the meeting_url (Zoom, Google Meet, Teams, Webex, GoTo), now or at join_at. The bot joins as a visible participant and records real people, and Recall bills the bot time to the customer's workspace, so only send a bot to a meeting the user asked for. To transcribe during the call, set recording_config.transcript.provider (for example {"recallai_streaming": {}}). recall_create_bot returns the bot id at once; poll recall_get_bot and read the last status_changes entry: joining_call, in_waiting_room, in_call_recording, call_ended, then done, or fatal with a sub_code that says why. To cancel a bot before it joins, use recall_delete_scheduled_bot; to end one in a call, recall_remove_bot_from_call.

Read the results once the bot is done: recall_get_bot lists its recordings, and each recording's media_shortcuts (transcript, video_mixed, audio_mixed, participant_events, meeting_metadata) carry data.download_url, a signed link to the file. recall_list_transcripts, recall_list_participant_events and the other artifact lists filter by recording_id. Download URLs expire; fetch the artifact again for a fresh one.

Transcribe after the call: recall_create_async_transcript with the recording id and a provider (for example {"recallai_async": {}}) returns a transcript with status.code processing; poll recall_get_transcript with its id until done or failed.

Lists page with a cursor: the next field is a full URL; pass its cursor query value as cursor. recall_list_bots pages with page.

Calendars: use Calendar V2 (recall_create_calendar, recall_list_calendar_events, recall_schedule_calendar_event_bot). Calendar V1 is not available through Deepline beyond recall_list_calendar_v1_users, because its calls need a per-user bearer token that Deepline does not return.

Results never carry secrets: passwords, client secrets, private keys, OAuth tokens and credential references come back as [REDACTED].

Deletes are permanent: recall_delete_bot_media, recall_delete_recording and the artifact deletes remove stored media for good.
