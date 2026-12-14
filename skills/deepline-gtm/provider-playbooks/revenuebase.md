# RevenueBase email verification

Use `revenuebase_verify_email` for one known email address. Set `metadata: true` on the original call for provider, MX, gateway and reason details. The primary `status` is `Valid`, `Invalid` or `Unknown`. An unknown provider does not imply an unknown verification result. Preserve an inconclusive result separately from invalid addresses.

The action reads the provider and can consume paid usage. Repeated verification can be billed again. Malformed requests fail validation. The standard endpoint permits one request per second per user, shared across that user's keys.

Batch jobs, account balance and credential rotation are excluded from this integration. API errors remain failures; a negative verification verdict is a completed check.
