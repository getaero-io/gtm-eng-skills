# LiveData

Use `livedata_find_professional_profile` with a LiveData organization API key that has People API access. Pass the associated `org_id` and one `matches` entry. Supply `email_address` or `name` in its `fields` array. Add `company.name` or `company.domain` if known.

The default `size` is one. Increase it up to five if you need to compare candidates. Read `matches[0].people` for the returned profiles. The optional `score` is LiveData's match score. An empty group is a valid no-result response.

If a request fails ambiguously, check your LiveData usage before submitting it again. A completed lookup can use your LiveData allowance.
