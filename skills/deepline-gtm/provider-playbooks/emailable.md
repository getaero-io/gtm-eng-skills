# Emailable

Connect your private API key. The account connection probe reads your account
without verifying an address. Public browser keys have origin restrictions and
cannot read account information.

`emailable_verify_email` returns the provider's `state`, `reason`, and `score`,
including disposable and catch-all flags. Nullable attributes stay nullable.
An `unknown` verdict means verification was inconclusive. HTTP 249 means the
request is still processing; repeat the same request within five minutes.
Do not treat that response as a completed verification.

`emailable_get_account` reads only your connected account. Batch verification
is not available in this implementation.
