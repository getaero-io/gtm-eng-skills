# LeadIQ

Connect the Secret Base64 API key from LeadIQ Settings → API Keys. Send the
encoded value as supplied. Do not decode it or add the Basic prefix yourself.

`leadiq_search_people` accepts a known email, LinkedIn profile URL, LeadIQ person
ID, or first and last name plus company domain/name. Its fixed query requests
current work emails and phones, employer, title and LinkedIn URL.

`leadiq_search_company` accepts a company domain, name, ID or LinkedIn identifier.
It returns company identity, description, industry and headcount. `strict: true`
requires all supplied company identifiers to match.

Both operations return the original GraphQL `data` envelope, including result
arrays and nullable fields. They do not save prospects, modify lists or export
CRM records. Empty results are returned normally. Any GraphQL `errors` array
fails the call even if partial data accompanies it.

The connected LeadIQ account pays for the selected data under its API agreement.
Deepline does not offer managed LeadIQ credentials. API entitlement, quotas and
vendor charges remain the account owner's responsibility.
