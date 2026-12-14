# Magellan Data

Supply the company’s website URL or domain. Parent and PE ownership lookups
return one request result containing ownership flags and details. A negative
ownership flag is useful data, not an execution failure.

Corporate family and PE portfolio calls require `credit_limit` to bound variable
expansion. Preserve the original result rows and nested lists; their lengths
and `output_count` may differ. A provider HTTP204 means the requested budget
was exceeded and remains an actionable failure.

These actions use synchronous APIs. Batch creation, asynchronous processing,
download purchase, account balances, social profiles and inactive-company
checks are excluded. Connect a Magellan Data API key to use these tools.
