# Website visitor monitors

Website visitor deanonymization identifies the people and companies visiting
the user's site. Its options: Snitcher, managed by Deepline
(`snitcher.website_sessions`, companies, no provider account), and the user's
own RB2B (`rb2b.visitor_events`) or Vector (`vector.visitor_events`) pixel. They have no
sample: rows arrive as soon as the RB2B or Vector webhook URL is pasted or the
tracker is installed, and a Play's listener sees only rows written after it exists. So the
destination is chosen, and its Play published, before you hand over the URL or
snippet.

1. **Check what is connected**, as for any monitor:
   - Slack: `deepline integrations slack status --json` says what Plays post
     with (`plays_send_with`). For `bot`, list channels with
     `deepline integrations slack channels --json` (the ones Bot by Deepline
     is in); for `old_connection`, `deepline notifications slack channels
--json`, where `isMember: false` means the app must be invited first;
     for `none`, Slack needs connecting. If you can't tell, say channel
     access is unverified.
   - `deepline search "monitor match -> CRM record or task" --categories crm`,
     and the same search with `--categories sequencing` for a sequencer.

2. **Ask where identified visitors go**, as the monitors recipe's Destination
   card. Recommend the best connected option and mark the others that need
   connecting first:

   ```markdown
   Where should identified visitors go? Rows arrive once <the webhook / the tracker> is live.

   - Slack: post each visitor to <channel>. (Recommended)
   - CRM: create or update the person or company in <CRM>, with a task for the owner.
   - Outreach sequence: add visitors to <sequence> in <sequencer>. <Needs connecting first.>
   ```

   A visitor is either a **person** or a **company**. RB2B says which in
   `profile_type`; a visitor deanonymization row is a person when `user_email` is set and a
   company when only the `company_*` columns are. Vector stores every event
   type the endpoint subscribes to: act only on `contact.visited` (filter the
   Play's listener on `event_type`) unless the user asked for others. A row
   with no email, LinkedIn URL or company to look up is skipped and reported,
   never sent to a lookup. For a sequence:
   - **Person with an email** (RB2B `business_email`, Vector `email`,
     visitor deanonymization `user_email`):
     add them directly.
   - **Person without one** (RB2B and Vector can identify someone by LinkedIn
     alone):
     find a verified email first, or skip and report the row. Say what this
     lookup costs before approval.
   - **Company:** first find decision makers there by title (name the titles,
     such as the buyer persona's VP and Director roles), keep only verified
     emails, then add those people. Say what this lookup costs per company
     before approval.

   Slack and CRM take both kinds; say so in the card when it matters.

3. **Publish the Play, then deploy.** Build the chosen step as a Play with a
   `sqlListeners` trigger. Its `tool` and `stream` are a key pair, not a table
   name: `rb2b.visitor_events` / `events`, `vector.visitor_events` / `events`,
   `snitcher.website_sessions` / `sessions` (Snitcher, managed by Deepline). Run `deepline plays check`, publish it,
   then deploy the monitor and hand over the URL or snippet.

If the user hasn't chosen yet and asked only for the URL or snippet, deploy and
hand it over. The deploy's `monitor_not_bound_to_play` warning means the
destination is still open: your final message ends with this bullet in place of
the monitors recipe's generic one, filled in with what step 1 found, even when
setup was blocked or the URL is not usable yet:

`- **Where should identified visitors go?** Slack (<channel, or needs connecting>), your CRM (<CRM, or needs connecting>) or an outreach sequence (<sequencer, or needs connecting>). Until then they're only stored. For a sequence, people with an email go in directly; for anyone else I'd first find a verified email or the company's decision makers.`

Leave visitors only in the Customer DB when the user declines all three.
