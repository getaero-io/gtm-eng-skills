# Salesloft agent guidance

Salesloft tools use the workspace's own Salesloft API key. Deepline does not charge for provider usage. The connected key must include every scope required by the operations an agent calls.

Prefer read operations before mutations. Resolve stable Salesloft IDs with list or fetch operations, then pass those IDs to create, update, delete, cadence-membership, activity, or workflow operations. Read pagination metadata and continue paging when a complete result set is required.

Creation, update, deletion, sending, redaction, import, bulk-job, webhook, and signal operations change customer data or start provider work. Confirm the intended records and payload before calling them. The operation description and generated schema are the source of truth for required identifiers and fields.

To add a person to a cadence, use `salesloft_cadence_memberships_create` with a person ID and a cadence ID. Adding people to a cadence, or activating one, can start email sends. Archiving cadences with `remove_all_people` also removes everyone from them.

`salesloft_cadence_bulk_memberships_create` adds every person its `people_filter` matches. List the people with the same filter first and confirm the count. `salesloft_users_update` can deactivate a user or change their role and seat, and `salesloft_accounts_update` can archive an account. Confirm these changes with the user first.
