# NeverBounce

Verify a single email collected at the point of entry, such as signup, form submission, or a button click. The result is `valid`, `invalid`, `disposable`, `catchall`, or `unknown`. Catch-all and unknown results are inconclusive. Flags and optional address information remain in the original response object.

NeverBounce prohibits using Single verification to check existing lists or databases one address at a time. Use its bulk API for those workflows; bulk jobs are not implemented by this connector.

Connect a NeverBounce V4 API key in the dashboard. This connector initially requires your own key. Account credit information is omitted from the public contract.

Sources: [Single check](https://developers.neverbounce.com/v4.0/reference/single-check), [usage guidelines](https://developers.neverbounce.com/v4.0/reference/usage-guidelines), [error handling](https://developers.neverbounce.com/v4.0/reference/error-handling).
