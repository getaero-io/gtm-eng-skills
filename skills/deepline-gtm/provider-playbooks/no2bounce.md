# no2bounce

Connect your no2bounce API token. Submit one or more addresses in `emailList`,
retain `data.trackingId`, and pass it as `trackingId` to the retrieval action.
Submitting creates a verification job and consumes your provider credits as
addresses are verified. Manage polling explicitly. Do not resubmit to check progress.

The retrieval action returns the provider's current snapshot. Its successful
execution means the snapshot was read, not that the verification job finished.
The documented large-job final response contains `data.catchall_status` and
`data.signedUrl`, a temporary CSV download link. Inline small-job results are
retained as returned, but the public docs do not specify their wire schema.

This integration requires your own provider credentials. Deepline-managed
credentials and managed settlement are not enabled.
