# Azure Data Explorer guidance

Call `adx_get_schema` first to learn exact table and column names and KQL types; pass `tableNames` when you already know which tables matter. Then write KQL for `adx_run_query`.

Queries are KQL, not SQL: start from a table and pipe operators, for example `Events | where Timestamp > ago(7d) | summarize count() by bin(Timestamp, 1d)`. Summarize in the query instead of pulling raw rows; results are capped by `rowLimit` and 24 MiB.

Pass user-supplied values through `parameters` (with `type`) rather than writing them into the query text.

The connector is read-only. Management commands (starting with `.`) and ingestion are refused. Do not end a query with `render`.

## Connect Azure Data Explorer

1. In the Azure portal, open the cluster and copy the **URI** from **Overview** (for Fabric, copy the Eventhouse **Query URI**). Enter it as **Cluster URI**, and enter the **Database** name.
2. In Microsoft Entra ID, open **App registrations → New registration**. Copy the **Directory (tenant) ID** and **Application (client) ID**, then create a secret under **Certificates & secrets**.
3. Grant the app read access to the database, for example by running `.add database <db> viewers ('aadapp=<client-id>;<tenant-id>')`, or under the database's **Permissions** in the portal.
4. Save, then use **Test** on the integration row. A successful test returns the principal and database Deepline queries as.

References:

- [Create a Microsoft Entra application registration in Azure Data Explorer](https://learn.microsoft.com/en-us/azure/data-explorer/provision-entra-id-app)
- [Kusto role-based access control](https://learn.microsoft.com/en-us/kusto/access-control/role-based-access-control)
