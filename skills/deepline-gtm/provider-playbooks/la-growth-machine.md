Use the connected workspace API key; API entitlement and sending identity limits belong to that customer account.

Search a lead before changing it. The search returns the first matching record; use leadId for an exact update. For name-based matching, provide firstname and lastname plus companyName or companyUrl. A missing lead remains an upstream 404.

Audience and campaign lists provide IDs. Campaign listing requires limit (maximum 25); use skip to fetch another page. Audience leads also use explicit skip/limit pagination.

Creating/updating a lead writes customer data. Passing an audience can create that audience, and membership in an active campaign can cause outreach. Passing note replaces the note. Matching, merge and overwrite behavior follow workspace settings. Check membership before manually repeating an ambiguous failed write.

Only documented customAttribute1 through customAttribute20 are accepted; values must be strings of at most 2,500 characters. Enrichment, explicit campaign launches, message sending and webhooks are outside this provider's initial scope.
