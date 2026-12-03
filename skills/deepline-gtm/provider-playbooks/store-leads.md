Connect an API key from a Store Leads Pro, Elite, or Enterprise account.

- Use `store_leads_enrich_company` with a store’s domain name to retrieve its ecommerce profile.
- Use `store_leads_find_companies` to search by keyword, technology, or one of the supported platforms. It returns up to 50 stores per request. Pass `next_cursor` with the same filters to retrieve another page. Start a new search when the cursor expires at the weekly data update.
