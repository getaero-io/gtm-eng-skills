# RB2B — Agent Guidance

RB2B website visitor events are delivered through a Deepline monitor. Create
the `rb2b.visitor_events` monitor, then use its callback URL in RB2B's webhook
configuration. Do not treat RB2B as a direct enrichment action.

Before handing over the URL, check which destinations are connected and ask
where identified visitors go: Slack, the CRM, or an outreach sequence. Publish
that Play first, since it sees only rows written after it exists. Follow the
deepline-gtm reference `references/website-visitor-monitors.md`.

Each row in `rb2b.visitor_events` is one identified visit, and `profile_type`
says what RB2B identified:

- `person`: `linkedin_url` is the visitor's LinkedIn profile, with name, title
  and business email when RB2B has them.
- `company`: sent when the customer turns on RB2B's "Send company-only
  profiles" setting. The person columns are null. `company_name`, `website`
  and `company_linkedin_url` identify the company.

A Play that reaches out to people should filter on `profile_type = 'person'`.
