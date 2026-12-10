Use Limadata for real-time person enrichment, company enrichment, email/phone finding, identity resolution, web search, AI research, and URL extraction.

Pricing is settled from Limadata's `x-credits-cost` response header whenever present, except `limadata_find_phone` and `limadata_batch_ad_audiences`. Phone lookup settles at the documented 10 Limadata credits only when a phone number is returned. Static credit notes are used for pre-run estimates and fallback settlement for other actions. Ad-audience batches settle once when the batch completes, for found profiles only; the submission header is Limadata's upfront debit and is not the charge. Amounts in these notes are Limadata credits, not Deepline charges; quote customers the Deepline price in US dollars from the tool's pricing.

The current OpenAPI snapshot contains only synchronous POST endpoints. Watch/webhook APIs are not present in this snapshot and are not exposed by this provider registration.
