# Salesfinity workflow

Connect an API key from the customer's Salesfinity team (Settings → Connections → API & Webhooks). A key sees only its own team. A missing or wrong key returns 403.

Find ids first. salesfinity_get_team lists the members; most writes need user_id, the member the call acts as (Sequencer writes need an active member). Use salesfinity_list_contact_lists, salesfinity_list_sequencer_sequences, salesfinity_list_dispositions and salesfinity_list_sequencer_mailboxes to find the other ids.

Dialer lists: salesfinity_create_contact_list fills the dialing queue right away. Contacts added one at a time with salesfinity_add_contact_to_list (without tag) or removed with salesfinity_remove_contact_from_list change only the saved list; run salesfinity_reimport_contact_list once afterwards to refresh the queue. A list holds up to 2,000 contacts per create; merge lists to go bigger.

Call history and coaching: salesfinity_list_call_logs, salesfinity_list_scored_calls and the analytics tools are read-only. They share a 120 requests per minute limit per team, so page with larger limits rather than many small calls.

Email and phone lookups spend the team's Salesfinity enrichment credits. salesfinity_enrich_email and salesfinity_enrich_phone take a LinkedIn profile URL and return a request _id with status pending; poll salesfinity_get_email_enrichment or salesfinity_get_phone_enrichment with that id every few seconds until status is completed or not-found. Every start call is a new, charged request, even for the same profile, so store results and never start a second lookup for a profile that already has one. salesfinity_get_enrichment_credits shows the balance.

The Sequencer sends real email and queues real calls. Only enroll people (salesfinity_add_contacts_to_sequencer_sequence, salesfinity_start_sequencer_enrollment_run), enable a sequence, or approve, resume or retry enrollments when the user asked for that sequence. Preview first: salesfinity_preview_sequencer_enrollment_run, salesfinity_preview_sequencer_template and salesfinity_preview_sequencer_policy change nothing. For an enrollment run, poll salesfinity_get_sequencer_enrollment_run with the run_id until it is completed, failed or cancelled; check salesfinity_list_sequencer_enrollment_attempts for people that were refused. To stop outreach at a company after a meeting is booked, call salesfinity_sequencer_account_action with dry_run true, show the result, then repeat without it.

Do-not-contact: salesfinity_create_sequencer_suppression and salesfinity_import_sequencer_suppression block emails, domains or phone numbers; removing an entry makes those people reachable again, so only do it on request.

Deletes are permanent, including salesfinity_delete_sequencer_sequence, which removes every enrollment record in it. Prefer finishing enrollments or disabling a sequence.
