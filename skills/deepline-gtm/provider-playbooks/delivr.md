# Delivr.ai intent

Connect both your Delivr.ai API key and API secret from the dashboard's
Settings > API keys. Delivr.ai bills live usage directly to your account.

Person lookup accepts an email, hashed email, LinkedIn profile URL, or a
person ID returned earlier. Company lookup accepts a domain or LinkedIn
company URL. Batch operations resolve many identifiers in one request.

Topic discovery finds people or companies showing buying intent for a topic
ID. Multi-topic operations accept several topic IDs. Preview operations return
up to 25 real, masked records without billing. The paid operations support
`dry_run: true` to return the exact billable record count without results or
billing. Read the described schema for each operation's pagination and filters.

A matched person can have no topics after filters. Preserve `matched`, the
`topics` array and the `as_of` date when interpreting results. A company lookup
without `topic_ids` returns its strongest 50 topics, not every topic.
