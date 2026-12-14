# Lightfield workflow

Connect an API key from the customer's Lightfield workspace (Settings → API keys, owner or admin). Run lightfield_validate_api_key first: it shows the key's scopes, and an empty list means full access. A 403 means the key lacks the scope the tool names in its description.

Read the data model before writing. lightfield_get_account_field_definitions (and the contact, opportunity, note, task, meeting and custom object versions) lists every field key, its type and its select options. System fields start with `$` (`$name`, `$website`); custom fields use their bare slug. `$website` and `$email` take a list of strings; select fields take an option id or label.

Find before you create. lightfield_list_accounts, lightfield_list_contacts and the other record lists take a JSON `filter`, for example `{"field": "$website", "operator": "contains", "value": "acme.com"}`, return 25 records per page and page with offset until offset reaches totalCount. Do not stop at a short page: records the key cannot read are left out of each page. Use lightfield_list_members to find member ids for owners and task assignees.

Creating an account or contact starts metered enrichment unless skipEnrichment is true; set it for bulk loads. Updates change only the fields and relationships sent; relationships take add, remove or replace. Deletes move records to the trash, and the restore tools bring them back. Merges keep the primary record and trash the duplicate.

When a write takes idempotency_key (creates, updates, merges, send_email, log_email), pass one and reuse it if you retry a call whose outcome you did not see; a new value writes again.

Only send email (lightfield_send_email), activate a sequence, publish a draft of an active sequence, or enroll contacts (lightfield_update_sequence_enrollments) when the user asked for it: these send real email and LinkedIn messages. To check a sequence first, run lightfield_start_sequence_test on one contact and read lightfield_get_sequence_test; it sends nothing. Creating or updating an automation makes it live at once.
