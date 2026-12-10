# GovFiles

Use company search or officer search to discover US entities across supported
jurisdictions. Use company lookup when the jurisdiction code and registry
number are already known. For physical locations, submit a local-business
batch with 1–500 rows and poll the returned batch id until it is `succeeded`
or `failed`; successful results include the complete result document inline.

To reach a person, take the `person_id` on a company search party or a
local-business batch person and pass it to `govfiles_get_person_contacts`
with `fields` set to `["email"]`, `["phone"]`, or both. Emails are validated
for deliverability and phones are mostly mobiles. Each returned email or phone
is billed, including on a repeat lookup of the same person, so keep the
result instead of asking twice. A contact that is not found is free. Check `do_not_call` before
dialing. A `person_id` can be null, and officer search rows do not carry one.

### Example: company to owner contact

Find the company, then look up one of its people. Add `--dry-run` to either
command to check the input and see the price without sending anything.

```bash
deepline run govfiles_search_companies_v2 --input '{"q":"acme","jurisdictions":"us_de","status":"active","limit":10}'
deepline run govfiles_get_person_contacts --input '{"person_id":"per_01abcdef","fields":["email","phone"]}'
```

Ask for one field when that is all you need, so a miss on the other is never
requested:

```bash
deepline run govfiles_get_person_contacts --input '{"person_id":"per_01abcdef","fields":["email"]}'
```

The result carries `email`, `phone`, and `do_not_call`. Replace
`per_01abcdef` with a `person_id` from the search result.

GovFiles uses an `X-API-Key` credential. GovFiles provider charges remain on
the connected account, while Deepline separately charges the Deepline balance for
billable search, direct lookup, and matched local-business operations.

## OpenSOSData migration

For an OpenSOSData-style legal-entity lookup with `entity_name` and `state`,
use `govfiles_search_companies_v2` with `q` set to the entity name and the
state's GovFiles jurisdiction code (for example, `us_de`), then use
`govfiles_get_company_v2` with the returned jurisdiction and registry number.
Use `govfiles_search_officers_v2` when the workflow needs person-to-company
relationships.

For OpenSOSData bulk local-business ownership enrichment, use
`govfiles_create_local_business_batch` and then
`govfiles_get_local_business_batch`. GovFiles accepts 1–500 rows per batch,
so a 1,000-row OpenSOSData request must be split into at least two batches.
Each row needs a business name and address; address-free name/state input is
not a semantic drop-in for local-business matching. Batch results can include
operator legal names, locations, and people, and provider billing applies
to rows that return at least one person. The contracted provider price is $0.10
per matched location; Deepline applies its standard customer markup on top of
that provider amount. Search rows are $0.01 each and direct entity lookup is
one $0.01 GovFiles credit; no-result searches and documented not-found lookups
are not charged.
