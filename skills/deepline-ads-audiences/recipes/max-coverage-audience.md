# Max Coverage Paid Ads Audience

Use this recipe when the user asks for maximum B2B paid-audience coverage, highest match rate, or to keep increasing coverage. The output is still paid ads audience upload data, not outbound contact data.

This recipe extends the default cost-effective pass. It should not skip validation, account discovery, consent checks, or holdouts.

## Success Metric

Optimize for incremental matched audience coverage, not raw enrichment coverage.

Primary metric:

```text
cost per incremental matched person =
  Deepline spend / additional matched people versus baseline
```

Report these values for every coverage layer:

- attempted rows
- row hits
- unique contacts with at least one uploadable hash
- unique hashes added
- remaining no-personal-hash contacts
- Deepline spend
- estimated incremental matched people after platform readback
- cost per incremental matched person after platform readback

## Required Preflight

Before enrichment spend:

1. Confirm the list can be used for paid ads audience creation.
2. Confirm enriched identifiers can be used for paid ads matching.
3. Confirm geography. Default to US-only for personal-identifier enrichment unless the user confirms broader rights.
4. Discover uploadable ad accounts and show `Account Name (Account ID)`.
5. Confirm platform credentials can create, sync, and read back audiences.
6. Create a holdout/control group before enrichment.
7. Set a budget cap for fallback beyond the L3 identifier waterfall.

Do not proceed to paid fallback if the ad account cannot be discovered or validated. Fix the activation path first, otherwise enrichment spend may create a list that cannot be uploaded.

## Coverage Ladder

Run the ladder in this order, but do not stop personal-email hash enrichment just because a contact already has a work email. Work-email hashes are the baseline and holdout; personal email hashes are additive identifiers that should be collected for as many eligible contacts as possible.

Use these scopes:

- Baseline scope: all rows with first-party uploadable identifiers.
- Personal-hash scope: all eligible rows with enough identity context for the provider, including rows that already have work-email hashes.
- Provider-dedup scope: for a given paid provider, skip only rows that already have a usable personal email hash from an earlier personal-hash provider, unless the user explicitly asks to test overlap.
- Expanded fallback scope: rows still missing an identifier after the L3 waterfall, not rows missing any uploadable identifier.

### L0: Source And Baseline

Build a baseline object from first-party identifiers:

- work email normalized and SHA-256 hashed once
- phone SHA-256 only if already present and permitted
- first name, last name, country, postal code where supported
- LinkedIn URL, company domain, company name, title for lineage and QA

Upload baseline separately. This is the denominator for lift.

### L1: Existing Hashes And Warehouse Edges

Use any existing paid-ads-safe hashes already present in the source system or warehouse.

Validation:

- accept only lowercase 64-character SHA-256 hex hashes;
- reject placeholders and malformed hashes;
- do not hash a provided hash again;
- record source columns used.

### L2: LinkedIn Repair

For rows missing verified LinkedIn profile URLs, look up the LinkedIn URL by name and company before LinkedIn-dependent hash providers. Include rows that already have work emails; LinkedIn repair is meant to unlock personal-hash providers and improve match coverage beyond the work-email baseline.

Use cleaned account/company aliases and validate identity before merging:

```text
"{{full_name}}" ("{{account_name}}" OR "{{linkedin_company_name}}") site:linkedin.com/in -inurl:dir -inurl:pub
"{{full_name}}" "{{title}}" "{{linkedin_company_name}}" site:linkedin.com/in -inurl:dir -inurl:pub
"{{full_name}}" "{{account_name}}" site:linkedin.com/in -inurl:dir -inurl:pub
```

Accept a candidate only when:

- URL is `linkedin.com/in/`;
- first and last names are compatible: accept exact names, filter unrelated family names, then use Jev through `ai_evaluate` to judge nicknames, initials, spelling variants and credentials against the supplied profile evidence, and retain its probability; require independent employer or other identity corroboration for non-exact names;
- company/title evidence supports the match;
- ambiguous results are profile-scraped and revalidated before merge.

Do not spend heavily on LinkedIn repair when coverage is already high. Report attempted rows and recovered verified URLs.

### L3: Identifier Waterfall

Run the identifier waterfall before broader fallback. Each layer runs only on rows every earlier layer missed, so no person is paid for twice. For a plain list of LinkedIn URLs, `prebuilt/linkedin-to-ads-audience` runs this order and uploads; `plays/enrich-audience-waterfall.play.ts` runs it on a CSV that needs custom handling.

| Layer | Tool                                                                                       | Sees                          | Billed                       |
| ----- | ------------------------------------------------------------------------------------------ | ----------------------------- | ---------------------------- |
| 1     | LimaData `limadata_find_audience_identifiers`, per row                                     | every row without a hash      | per call                     |
| 2     | ContactOut `contactout_get_hashed_email_identifiers`, batches of 5 to 100                  | LimaData misses               | per matched profile          |
| 3     | Aviato `aviato_pull_email_hash`, per row                                                   | profiles in `unmatched`       | per request, hit or miss     |
| 4     | ContactOut `contactout_linkedin_contact_info`, `email_type: 'none'`, `include_phone: true` | Aviato misses with a LinkedIn | only when a phone comes back |

On a 100-profile customer sample this order covered 95 profiles for about 36 Deepline credits per 100: LimaData 67, ContactOut hashes 12 more, then Aviato and ContactOut phones for most of the rest. Quote prices from `deepline describe <tool_id>` when asking for budget.

Use provider hashes as-is when they are valid SHA-256. Extract hashes only from explicit hash fields such as `hashed_emails[].normalized_hash` (LimaData), `hashedEmails[]` (Aviato) and `matches.emails[]` (ContactOut). Never upload a JSON object string as a hash value.

Layer 4 buys phones only. The personal emails that endpoint can return are the same addresses layer 2 already returned as hashes, so requesting them adds cost and no people. Hash each phone twice, digits including the country code: Google matches `sha256('+' + digits)`, Meta `sha256(digits)`. LinkedIn audiences match emails only, so phone-only rows go to Google and Meta, not LinkedIn.

LimaData's batch endpoint `limadata_batch_ad_audiences` found slightly fewer people than per-row calls on the same sample (65 versus 67 of 100) but returns richer rows: phone, name and geo hashes beside the email hashes. Offer it when the customer wants more identifiers per matched person, not as the default layer 1.

#### ContactOut hashed identifiers (layer 2)

It behaves differently from the per-row layers, so handle it carefully:

- **Batch only.** Send 5 to 100 unique LinkedIn URLs per call. Fewer than 5 is rejected with HTTP 400, so a remainder under 5 skips straight to layer 3.
- **The hashes are an unattributed pool.** ContactOut returns a flat `matches.emails` list with no mapping back to the input profiles. Merge them into the audience-level hash pool, never into per-row `email_sha256` cells.
- **`unmatched` says who missed.** Forward exactly those profiles to layer 3. A partial `matches_found` with no `unmatched` list cannot say who missed: forward none of that batch and count it as missing.
- **Billing is per matched profile.** Report cost from `matches_found`, never from the hash count; one profile can return several hashes.
- **A zero-match batch returns HTTP 404** with `No hashed emails found`. That is a normal empty result and is not billed: every profile in it goes on to layer 3.

Measure its contribution as matched profiles plus net-new unique hashes added to the pool:

```text
contactout_net_new = |contactout_hashes - existing_pool|
```

For `max_coverage`, a second ContactOut pass over rows that already have a hash can add more addresses for people already covered (about a quarter of what it returns is a second address). That buys match odds, not new people; run it only within the budget cap. `shared/contactout-hash-pool.md` has the trade-off.

### L4: Raw Personal-Email Waterfall

Run this only when max coverage is requested and the budget cap covers it.

Try raw personal-email providers on rows still missing an identifier after the L3 waterfall. Do not exclude a row merely because it has a work email hash. ContactOut is not listed: its personal emails are the addresses L3 layer 2 already returned as hashes.

1. LeadMagic personal email
2. Wiza
3. Datagma
4. Crustdata
5. Prospeo
6. FullEnrich
7. People Data Labs or Deepline native personal-email waterfall

Provider output rules:

- include only fields explicitly typed as personal email;
- reject untyped scalar emails when they may be work emails;
- normalize raw personal emails with trim + lowercase;
- validate email syntax;
- SHA-256 hash exactly once;
- upload only `email_sha256` by default.

### L5: Phone Hashes

L3 layer 4 already buys phones for the rows every email layer missed, billed only on a hit. Beyond that, do not buy mobile phones by default.

Add more phone hashes only when:

- phones are already present and permitted; or
- the user explicitly approves broader mobile-phone enrichment and the budget cap.

Hash each phone twice from its digits including the country code: Google `sha256('+' + digits)`, Meta `sha256(digits)`. LinkedIn ignores phones. Report phone-derived lift separately from email-derived lift.

### L6: Upload Variants

Create separate upload objects:

- baseline work identifiers
- baseline plus existing personal hashes
- baseline plus the L3 waterfall identifiers
- baseline plus max-coverage personal-email fallback
- phone-hash variant if used
- geo or account-tier cuts when relevant

Do not overwrite variants during experimentation. Separate audiences are required to calculate lift.

### L7: Platform Readback

After upload, poll platform status. Google's match rate is at `data.audience.match_rate_percentage`:

```bash
deepline run google_ads_audiences_get_audience_status --input '{"account_id":"<google_customer_id>","audience_id":"<audience_id>"}'
deepline run meta_audiences_get_audience_status --input '{"ad_account_id":"act_<meta_ad_account_id>","audience_id":"<audience_id>"}'
deepline run linkedin_ads_audiences_get_audience_status --input '{"account_id":"<linkedin_account_id>","audience_id":"<audience_id>"}'
```

Do not claim success from upload receipt alone. Success requires create, sync, and readback.

## Stop Conditions

Stop expanding coverage when any of these are true:

- budget cap is reached;
- remaining rows lack enough identity context for reliable lookup;
- provider returns are mostly work emails or invalid hashes;
- marginal unique-hash lift is below the user-defined threshold;
- platform match-rate lift does not justify another fallback layer;
- geography/rights constraints block further enrichment;
- account credential preflight fails.

When stopping, report the exact blocker and the next highest-value option.

## Reliability Checks

Before upload:

- `malformed_hashes = 0`
- `raw_email_fields_in_hash_only_payload = false`
- `double_hashed_provider_hashes = 0`
- `holdout_leaks = 0`
- `duplicate_hashes` are deduped before upload
- account name and ID are confirmed
- upload permission is confirmed

After upload:

- audience exists in the right account
- membership status is open or processing
- upload key type is correct
- invalid rows are reported
- match rate is reported only after platform returns it

## Final Report Shape

Use this structure:

```text
Coverage mode: max_coverage
Source rows:
Holdout rows:
Uploadable baseline rows:
Final uploadable rows:
Unique hashes by layer:
Remaining no-personal-hash rows:
Deepline spend:
Audience IDs by platform:
Current platform match rates:
Incremental matched people:
Cost per incremental matched person:
Recommended activation audience:
Remaining blockers:
```

The recommendation should be based on platform match-rate readback and economics, not on the file with the most enriched columns.
