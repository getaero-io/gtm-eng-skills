# Twain

Connect your own Twain API key. Operations use that account’s workspaces,
agents, campaigns and automations. Deepline does not bill Twain usage.

List campaigns, then pass a campaign ID and a contact to generate a researched
outreach sequence. The contact needs at least one of `linkedin_profile_url`,
`work_email` or `company_domain`. Configure the campaign and its message steps
in Twain first. Generation writes content and can create the campaign’s sequence
on its first generation. `add_contact_to_campaign: true` also stores or updates
the contact. Twain writes email, LinkedIn and call messages; it does not send them.

Generation is synchronous. `HIGH` is the default research depth; `BASE` uses
minimal research and `ULTRA` adds strategy but can take several minutes. A timeout
does not prove that generation failed. Check Twain before retrying an ambiguous
request. Callback-only generation and automation enrollment are not exposed.

Listing automations reads existing configuration and does not enroll contacts,
start, stop or change those automations. An empty list is a valid account result.
Optional research, thesis, strategy, subject lines and other fields may be null
or absent depending on the account, contact and selected depth.
