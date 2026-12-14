# MadKudu legacy Scoring API

Connect a customer-owned legacy Scoring API key. Modern MadAPI personal keys are a separate credential and API.

Use the person lookup for an email address and the company lookup for a domain. Both return the full provider profile and any available customer-fit scoring fields. Scores use the customer's configured model; Clay's shared default model is not provided.

The ping action verifies connectivity without retrieving a score. Enriched-payload submissions, model administration and job-change discovery are outside this scope. Account entitlements and provider usage limits still apply.
