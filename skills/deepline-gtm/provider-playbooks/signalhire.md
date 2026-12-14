# SignalHire

Connect a customer-owned SignalHire API key. Submit 1–100 LinkedIn URLs, email addresses, phone numbers or SignalHire profile UIDs in `items`, with `withoutWaterfall=true`.

This operation reads SignalHire's existing internal data and returns synchronously. It does not start external enrichment or require a callback server. Contact coverage can be lower and data can be older than the vendor's asynchronous waterfall.

Read every array element's `status`. A successful element carries a `candidate`; failed, duplicate or exhausted-credit elements do not establish a matched person. A completed request does not mean every item matched. Preserve each element's `item` when matching results to inputs.

The customer account's SignalHire credits and plan entitlements apply. Requests can consume credits. A retry can repeat that usage. Callback mode, profiles without contacts, prospect search and Company API operations are outside this integration's initial scope.
