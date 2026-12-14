# AgentMail

Connect your own AgentMail API key from the AgentMail Console. The key controls access to your organization, pod, or inbox. This integration uses the US `api.agentmail.to` endpoint. EU, x402 and MPP payment transports are not supported.

List inboxes, then use an inbox ID to read messages, conversation threads and drafts. Lists return one page. Pass `next_page_token` from the provider response as `page_token` to fetch another page; the connector never follows pages automatically. Get Thread returns one page of messages, ordered ascending within that page; its limit cannot exceed 100.

Send Message, Reply To Message and Send Draft send email to real recipients. Create Draft and Update Draft persist changes; setting `send_at` also schedules delivery. A draft's `in_reply_to` and `forward_of` are mutually exclusive. `reply_all` on a reply draft cannot accompany explicit `to`, `cc` or `bcc`. The provider enforces these relationships, sender permissions, plan capacity, and recipient restrictions. A send response contains message/thread IDs, not a delivery guarantee. Repeating a send can send duplicate email.

Draft updates preserve omitted fields; supported fields can be cleared with `null`, and `send_at: null` cancels scheduling. No inbox creation, destructive deletes, webhook/monitor registration, calendar, file upload/download, account/signup/key management, pod or domain administration is exposed in this initial scope.

Every operation is BYOK and no-bill in Deepline. AgentMail subscriptions, capacity add-ons and sending quotas remain on your connected account. No shared platform credential is available.
