# Deepline Analytics — Agent Guidance

Deepline Analytics captures website-session events through a Deepline
monitor. Use the `deepline.analytics` setup flow to configure domains and
receive the tracker installation instructions. Do not expose the upstream
provider name in customer-facing guidance.

A session row is written only when the visitor identified themselves by email
(`user_email`) or their visit was traced to a company (`ip2company_status` is
`identified`). Anonymous sessions from home or ISP networks are kept as raw
deliveries and never become rows. So `user_email` is null for company-identified
sessions, and every `company_*` column is null for email-identified visitors
whose IP has no company. A resumed session updates its existing row.
