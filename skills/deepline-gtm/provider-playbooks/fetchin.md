# Fetchin

Supply `profileUrlOrUrn` or `companyUrlOrUrn` for profile/company lookups.
Post comments and reactions use `postUrlOrUrn`. Preserve returned URNs and cursor
tokens exactly. Feeds and engagement return one page per call. Search accepts
`query`, `authorProfiles` or `authorCompanies` and returns an opaque next cursor.

The profile action retrieves the standard profile. `fullProfile=true` is
unavailable. An organization URL may return an organization-shaped profile;
inspect the original response instead of assuming a person.

A documented provider not-found is `no_result`; authentication, quota and server
errors remain failures. Empty successful search pages remain completed results.
BYOK is available through a connected Fetchin API key. Managed availability
depends on the administrator's configured provider access.
