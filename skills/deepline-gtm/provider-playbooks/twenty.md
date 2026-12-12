# Twenty CRM

Connect a Twenty Cloud key from **Settings → Developers → API**. Its role
controls access to people, companies, and individual fields.

List actions return one page from `data.people` or `data.companies`. Pass
`pageInfo.endCursor` back as `starting_after` when `pageInfo.hasNextPage`
is true. Use `fields` to select a comma-separated list of fields. For
example, use `emails.primaryEmail[eq]:jane@example.com` as the filter to
find a person by email.

Use the returned Twenty record ID for get or update actions. To link a
person to a company, set `companyId` to the company's Twenty record ID.
Creates and updates write to the CRM. After an uncertain write, look up the
record before trying the write again.

The Core REST schema is generated per workspace. The checked-in OpenAPI
snapshot covers the standard People and Companies routes this connector uses.
The request fields are scoped to documented standard fields. Record fields
can vary by workspace, role, and the `fields` selection.

- [Twenty Core REST API](https://docs.twenty.com/developers/extend/api)
- [Twenty REST integration tests](https://github.com/twentyhq/twenty/tree/main/packages/twenty-server/test/integration/rest/suites)
