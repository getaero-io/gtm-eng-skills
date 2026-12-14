# ZoomInfo guidance

Use the five search actions to discover candidate records. Use
`zoominfo_lookup` to resolve documented filter values before building searches.

Send the JSON:API envelope exactly as documented:

```json
{
  "data": {
    "type": "CompanySearch",
    "attributes": {
      "companyName": "ZoomInfo"
    }
  }
}
```

Search results preserve the provider's `data`, `meta`, and `links` under the
Deepline result envelope. Read rows from `result.data.data`, pagination metadata
from `result.data.meta`, and pagination links from `result.data.links`. Do not
unwrap or discard pagination metadata.

Use the Deepline catalog to confirm current ZoomInfo enrichment pricing. Use
provider examples to understand the response shape before calling a tool with
the user’s authorized connection.

ZoomInfo tool results retain the provider response in `toolResponse.rawV2`, including
array-valued response fields such as `company` and `familyTree`. The `company_name`
convenience getter uses the first provider-reported company name; inspect the observed response and read the full
array when you need every associated company or family-tree entry.
