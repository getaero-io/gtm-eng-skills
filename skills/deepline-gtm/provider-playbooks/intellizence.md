# Intellizence

Connect your own Intellizence API key. Queries use the datasets, company domains, signals and historical access enabled on that subscription.

Company news searches only configured domains and trigger codes. Use `limit` and the last article ID as `nextId`; a page shorter than `limit` is the last page. Dataset queries return `dataset`, and may include `hasMore` and `nextId` when a limit is supplied. Follow the returned cursor without changing the filters.

Dataset actions accept company and date filters; M&A distinguishes acquiring, acquired and selling companies. `ANNOUNCED` queries active records; `LAST-MODIFIED` can include deactivated records with status 0. A status 0 record is data, not a pending job. Point-in-time actions require `asof` and return dataset revisions available at that time; company profile details remain current.

These are synchronous reads. No subscription settings change and no background job is launched. Empty news or dataset arrays indicate no matches. Business errors can use HTTP 200 and are reported as failures.
