Use your own ActiveCampaign API key and the full account API URL from Settings > Developer. Each user has a separate key. Do not derive the URL from an account name. This integration initially supports account hosts ending in `.api-us1.com`; other regional hosts are unavailable. Deepline does not bill for these tools.

Search contacts by email before creating a new record. Create fails for an existing email; sync creates or updates and preserves omitted fields. Contact and tag writes can start your account automations. Subscription status 1 subscribes and 2 unsubscribes; changes can send autoresponders, campaign or notification email and trigger webhooks. Check the operation options and customer consent before changing subscription state.

List results keep the provider contacts/lists/tags arrays and meta object. Page with limit and offset. The maximum page size is 100. Account API rate limits are shared with your other integrations. A 429 is retryable after the provider Retry-After delay.

Advanced custom-field and operator filters are not supported. Use the documented simple contact/email/name/list/tag filters.
