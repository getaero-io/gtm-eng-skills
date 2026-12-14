# Nooks

Use Nooks to inspect a connected customer's sales-engagement workspace.

- Use list actions to find IDs, then fetch a specific sequence, prospect,
  account, task, call, mailbox, user, sequence state, step, disposition, or
  email template.
- Keep pagination bounded. Nooks supports cursor pagination with `page[size]`
  up to 100 and `page[after]` or `page[before]`.
- Use at most three comma-separated top-level `include` values. Nested includes
  are not supported.
- Mutations and email reads are unavailable through this integration. Creating
  sequence state in Nooks can trigger immediate enrichment and consume workspace
  entitlements.
- Do not use the deferred `call.logged` webhook as a polling or monitor
  substitute.
