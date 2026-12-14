Connect your PhantomBuster workspace API key. If you already have a container
ID, call `phantombuster_get_container` with that ID and `withResultObject:
"true"` to read the stored result. Its `resultObject` field is a JSON string
when present. Check the run status and exit code before consuming the result.

For the latest completed run, call `phantombuster_list_containers` with the
agent ID and `mode: "finalized"`. Select the returned container with the
greatest `endedAt` timestamp. The API does not document list ordering. If
`maxLimitReached` is true, do not treat the page as exhaustive. Use
`beforeEndedAt` when fetching older runs.

These actions read existing runs. They do not start automations.
