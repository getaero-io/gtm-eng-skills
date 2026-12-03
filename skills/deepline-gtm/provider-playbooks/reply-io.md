# Reply.io

Connect a personal or team API key from your Reply.io account. Give it contacts read and write or sequences read scopes as needed. Organization keys that require an impersonation header are outside this integration.

Find customer contacts by email with `reply_io_find_contacts_by_email`. List customer outreach sequences with `reply_io_list_sequences`. Both return one page. Use `skip` and check `hasMore` to continue.

Create or update contacts by email with `reply_io_upsert_contacts`. Each item requires email and firstName, and the request must explicitly set options.overwriteExisting to true. Inspect each item status and error, since an HTTP 200 may contain failed items. The operation does not enroll contacts or send messages. Updating an existing contact can change profile or custom fields used by an active sequence. Check the contact by email before retrying after an ambiguous response.
