# Vector — Agent Guidance

Vector website visitor events are delivered through a Deepline monitor. Create
the `vector.visitor_events` monitor, then use its callback URL in Vector's
webhook configuration. Do not treat Vector as a direct enrichment action.

Before handing over the URL, check which destinations are connected and ask
where identified visitors go: Slack, the CRM, or an outreach sequence. Publish
that Play first, since it sees only rows written after it exists. Follow the
deepline-gtm reference `references/website-visitor-monitors.md`.

Every Vector event type the endpoint subscribes to is stored, one row per
delivery, named by `event_type`: `contact.visited` is a person visiting the
site; `company.visited`, `contact.intent`, `visitor.identified` and `contact`
are stored with their full body in `_dl_payload`. Filter a bound Play on
`event_type` when it should react to visits only.

Every column except `event_type` can be null. Vector marks all fields optional,
its webhook-endpoint body carries no `vvid`, `companyDomain`, `pageUrl` or
`location`, and non-visit events carry no person. `visited_at` and
`_dl_occurred_at` come from `lastVisitAt`, or `timestamp` in the webhook-endpoint
body.
