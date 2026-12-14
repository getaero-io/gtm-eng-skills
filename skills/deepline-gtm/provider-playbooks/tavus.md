Connect your own Tavus API key. Resources belong to that Tavus account.

List faces to select a face (also called a replica). Generate video requires
`replica_id` plus exactly one of `script` or `audio_url`; the ID is the `face_id`
returned by list faces. Generation returns a handle. Call get video until its
status is `ready`, `error`, or `deleted`; `queued` and `generating` are pending.
Download and stream URLs are populated when ready. List videos is zero-indexed.

Create conversation starts a real-time session, with `face_id` or a PAL that has
a face configured in Tavus. The returned conversation URL joins that room. Get
conversation reports `active` or `ended`; `verbose=true` includes events and
transcripts when available. End conversation performs routine room cleanup.
Delete conversation removes stored data. No automatic polling or scheduling is
provided. Face training and PAL configuration remain in Tavus.
