<!-- GENERATED FROM ProviderMonitorCapabilityDefinition; content-sha256: 45d00b7cd51a7b0d8bc6413601eefcb9ef907d9a8f0103e0dd6b4e22794e77ba; run bun run docs:monitor-contract -->

# Monitor Contract Reference

This factual reference is generated from the same monitor capability contracts used by validation and the live `tools list` / `describe` surfaces. Keep rationale and workflows in hand-written guides.

## Shared lifecycle

- monitors check validates a definition locally and does not deploy, spend balance, or prove a future event will arrive.
- monitors deploy is a full desired definition. Use deploy --dry-run to inspect provider and Deepline charge effects; use monitors update for a patch.
- monitors get returns the stored deployed definition plus monitor_spec, whose fields list the deployable payload paths, descriptions, constraints, and provider-specific semantics for that monitor type.

## Shared errors

- Validation errors name the payload path and expected contract value; correct the definition and rerun monitors check.
- A paused monitor needs a balance or entitlement correction before reactivation. Deepline exposes Deepline pricing only.

## `contextdev.web_monitor`

Watches a web page, a sitemap, the key pages of a site, or a web search on a schedule and reports what changed: page text diffs, changes that match plain-language instructions, URLs added to or removed from a sitemap, or new search results. Each run lands in Customer DB and can trigger Plays.

### Executable examples

#### Changelog page: report only meaningful changes

```json
{
  "key": "contextdev-acme-changelog",
  "tool": "contextdev.web_monitor",
  "payload": {
    "target": {
      "type": "page",
      "url": "https://acme.com/changelog",
      "instructions": "Report new features, deprecations, and breaking changes. Ignore dates and typo fixes."
    }
  }
}
```

#### Pricing page: every text change, every 6 hours

```json
{
  "key": "contextdev-acme-pricing",
  "tool": "contextdev.web_monitor",
  "payload": {
    "target": {
      "type": "page",
      "url": "https://acme.com/pricing",
      "exclude_selectors": ["footer"]
    },
    "change_detection": {
      "type": "exact"
    },
    "schedule": {
      "frequency": 6,
      "unit": "hours"
    }
  }
}
```

#### New blog and careers pages from a sitemap

```json
{
  "key": "contextdev-acme-sitemap",
  "tool": "contextdev.web_monitor",
  "payload": {
    "target": {
      "type": "sitemap",
      "url": "https://acme.com/sitemap.xml",
      "include": ["/blog/", "/careers/"]
    }
  }
}
```

#### Key pages of a competitor site

```json
{
  "key": "contextdev-acme-site",
  "tool": "contextdev.web_monitor",
  "payload": {
    "target": {
      "type": "extract",
      "url": "https://acme.com",
      "instructions": "Track plans, prices, and integrations. Report launches, price changes, and removed plans."
    },
    "schedule": {
      "frequency": 7,
      "unit": "days"
    }
  }
}
```

#### New web coverage about a company

```json
{
  "key": "contextdev-acme-news",
  "tool": "contextdev.web_monitor",
  "payload": {
    "target": {
      "type": "search",
      "query": "\"Acme Corp\" funding OR acquisition OR launch",
      "instructions": "Report funding, acquisitions, and product launches."
    },
    "credential": "deepline"
  }
}
```

### Outputs

| Stream    | Customer DB table                       | Meaning                                                                                               |
| --------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `runs`    | `contextdev.contextdev_monitor_runs`    | One row per completed Context.dev monitor run, baseline included, with whether it found a change.     |
| `changes` | `contextdev.contextdev_monitor_changes` | One row per detected change: summary, importance, diff, added, removed or matched URLs, and evidence. |

#### Fields

| Field              | Semantics                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`             | Optional display name for the Context.dev monitor, up to 200 characters. Defaults to the Deepline monitor key.                                                                                                                                                                                                                                                                                                                                                                  |
| `target`           | What to watch. `page`: one page (url; optional instructions, include_selectors, exclude_selectors, normalize_whitespace, actions). `sitemap`: a sitemap URL (url; optional include, exclude, max_urls). `extract`: the pages of a site that matter (url and instructions; optional schema, max_pages, max_depth, follow_subdomains). `search`: new web results (query; optional instructions).                                                                                  |
| `change_detection` | Optional. `exact` reports every text, URL, or result difference; `semantic` reports only changes that matter under target.instructions. Inferred when omitted: semantic for extract and search targets and for a page with instructions; exact for a page without instructions and for sitemap. Set `exact` on a search target to get every new result. Sitemap is exact only; extract is semantic only.                                                                        |
| `schedule`         | How often the monitor runs, from every 10 minutes to once a year, as a fixed interval (no weekday-only schedules). Every completed run is billed on the Deepline-managed account, so the interval sets the cost: when the request does not say how often, ask the user whether to run it daily or weekly before deploying, with the monthly cost of each. Omitted, it runs once a day.                                                                                          |
| `tags`             | Optional labels stored on the Context.dev monitor and its changes, up to 19 of 1 to 50 characters. Tags starting with "deepline\_" are reserved.                                                                                                                                                                                                                                                                                                                                |
| `credential`       | Which provider account runs this monitor. "auto" (default) uses the workspace's connected key when there is one and Deepline's managed account otherwise. "deepline" always uses Deepline's account and bills its provider usage to your Deepline balance. "byok" always uses the workspace's own key; the provider bills the workspace directly. "auto" is resolved once, at the first deploy; later updates keep that account unless you set "deepline" or "byok" explicitly. |

#### Pricing, identity, and updates

- Pricing: Use the Deepline pricing returned by describe, check, or deploy --dry-run. Provider spend is not exposed.
- Identity: This monitor uses the provider capability identity declared by Deepline.
- Update: Use monitors update for a patch or deploy for a complete desired definition.
- Backfill: Existing Customer DB rows are retained; this capability does not promise provider backfill unless its provider documentation says otherwise.

#### Troubleshooting

- **Validation failed:** Correct the reported payload path, then run monitors check again.

## `exa.search_monitor`

Runs an Exa web search on a schedule and delivers only new results: news, announcements, launches, filings, and other pages that match a natural-language query. Each run lands in Customer DB and can trigger Plays.

### Executable examples

#### Daily public RFPs

```json
{
  "key": "exa-fleet-software-rfps",
  "tool": "exa.search_monitor",
  "payload": {
    "search": {
      "query": "City and county government RFPs for fleet management software"
    },
    "trigger": {
      "period": "1d"
    }
  }
}
```

#### Competitor launches with summaries

```json
{
  "key": "exa-competitor-launches",
  "tool": "exa.search_monitor",
  "payload": {
    "search": {
      "query": "product launch announcements from Acme Corp",
      "contents": {
        "summary": true
      }
    },
    "trigger": {
      "period": "6h"
    },
    "credential": "deepline"
  }
}
```

#### Job postings on applicant-tracking boards only

```json
{
  "key": "exa-gtm-engineer-postings",
  "tool": "exa.search_monitor",
  "payload": {
    "search": {
      "query": "GTM engineer job posting",
      "includeDomains": [
        "jobs.ashbyhq.com",
        "job-boards.greenhouse.io",
        "jobs.lever.co",
        "*.myworkdayjobs.com"
      ]
    },
    "trigger": {
      "period": "1d"
    }
  }
}
```

### Outputs

| Stream    | Customer DB table         | Meaning                                                                            |
| --------- | ------------------------- | ---------------------------------------------------------------------------------- |
| `runs`    | `exa.exa_monitor_runs`    | One row per completed Exa monitor run, with its synthesized content and citations. |
| `results` | `exa.exa_monitor_results` | One row per new search result in a completed run.                                  |

#### Fields

| Field          | Semantics                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`         | Optional display name for the Exa monitor.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `search`       | The Exa search to repeat. Exa only returns results that are new since the previous run.                                                                                                                                                                                                                                                                                                                                                                                         |
| `trigger`      | How often Exa runs the search.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `outputSchema` | Optional Exa output schema for a synthesized summary of each run: `{"type":"text"}` (default) or `{"type":"object","properties":{...}}`.                                                                                                                                                                                                                                                                                                                                        |
| `metadata`     | Optional string labels stored on the Exa monitor and echoed in each run. Keys starting with "deepline\_" are reserved.                                                                                                                                                                                                                                                                                                                                                          |
| `credential`   | Which provider account runs this monitor. "auto" (default) uses the workspace's connected key when there is one and Deepline's managed account otherwise. "deepline" always uses Deepline's account and bills its provider usage to your Deepline balance. "byok" always uses the workspace's own key; the provider bills the workspace directly. "auto" is resolved once, at the first deploy; later updates keep that account unless you set "deepline" or "byok" explicitly. |

#### Pricing, identity, and updates

- Pricing: Use the Deepline pricing returned by describe, check, or deploy --dry-run. Provider spend is not exposed.
- Identity: This monitor uses the provider capability identity declared by Deepline.
- Update: Use monitors update for a patch or deploy for a complete desired definition.
- Backfill: Existing Customer DB rows are retained; this capability does not promise provider backfill unless its provider documentation says otherwise.

#### Troubleshooting

- **Validation failed:** Correct the reported payload path, then run monitors check again.

## `rb2b.visitor_events`

Ingest RB2B identified-visitor webhook events after you add the Deepline endpoint in RB2B. Each row has profile_type person or company; company-only profiles leave the person columns null.

### Executable examples

#### Website visitors

```json
{
  "key": "rb2b-website-visitors",
  "tool": "rb2b.visitor_events",
  "payload": {}
}
```

### Outputs

| Stream   | Customer DB table     | Meaning                                                                                                                                                |
| -------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `events` | `rb2b.visitor_events` | RB2B visitor webhook events delivered to Deepline. profile_type is person or company; company rows carry company_linkedin_url and null person columns. |

#### Pricing, identity, and updates

- Pricing: Use the Deepline pricing returned by describe, check, or deploy --dry-run. Provider spend is not exposed.
- Identity: This monitor uses the provider capability identity declared by Deepline.
- Update: Use monitors update for a patch or deploy for a complete desired definition.
- Backfill: Existing Customer DB rows are retained; this capability does not promise provider backfill unless its provider documentation says otherwise.

#### Troubleshooting

- **Validation failed:** Correct the reported payload path, then run monitors check again.

## `rb2b_oem.visitors`

Identify the people and companies visiting your websites through the Website visitor deanonymization snippet.

### Executable examples

#### Website visitors, company and person

```json
{
  "key": "rb2b-managed",
  "tool": "rb2b_oem.visitors",
  "payload": {
    "domains": ["www.example.com"],
    "customer_id": "dlv1_example"
  }
}
```

### Outputs

| Stream   | Customer DB table     | Meaning                                                                                                                                              |
| -------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `events` | `rb2b.visitor_events` | Visitors identified on your websites, in the RB2B visitor table. profile_type is person or company; managed rows have \_dl_source_provider rb2b_oem. |

#### Fields

| Field         | Semantics                                                                           |
| ------------- | ----------------------------------------------------------------------------------- |
| `domains`     | Provider-specific domains monitor filter.                                           |
| `customer_id` | The workspace's Website visitor deanonymization marker, as the setup page shows it. |

#### Pricing, identity, and updates

- Pricing: Use the Deepline pricing returned by describe, check, or deploy --dry-run. Provider spend is not exposed.
- Identity: This monitor uses the provider capability identity declared by Deepline.
- Update: Use monitors update for a patch or deploy for a complete desired definition.
- Backfill: Existing Customer DB rows are retained; this capability does not promise provider backfill unless its provider documentation says otherwise.

#### Troubleshooting

- **Validation failed:** Correct the reported payload path, then run monitors check again.

## `snitcher.website_sessions`

Website visitor deanonymization with Snitcher, managed by Deepline: identify the companies visiting your website from signed, session-based activity of the Deepline tracker on your site.

### Executable examples

#### Website sessions

```json
{
  "key": "website-visitor-sessions",
  "tool": "snitcher.website_sessions",
  "payload": {
    "domains": ["example.com"]
  }
}
```

### Outputs

| Stream     | Customer DB table             | Meaning                                         |
| ---------- | ----------------------------- | ----------------------------------------------- |
| `sessions` | `deepline_analytics.sessions` | Signed, session-based website visitor sessions. |

#### Fields

| Field            | Semantics                                        |
| ---------------- | ------------------------------------------------ |
| `domains`        | Provider-specific domains monitor filter.        |
| `formTracking`   | Provider-specific formTracking monitor filter.   |
| `clickTracking`  | Provider-specific clickTracking monitor filter.  |
| `customEvents`   | Provider-specific customEvents monitor filter.   |
| `waitForConsent` | Provider-specific waitForConsent monitor filter. |

#### Pricing, identity, and updates

- Pricing: Use the Deepline pricing returned by describe, check, or deploy --dry-run. Provider spend is not exposed.
- Identity: This monitor uses the provider capability identity declared by Deepline.
- Update: Use monitors update for a patch or deploy for a complete desired definition.
- Backfill: Existing Customer DB rows are retained; this capability does not promise provider backfill unless its provider documentation says otherwise.

#### Troubleshooting

- **Validation failed:** Correct the reported payload path, then run monitors check again.

## `deepline_native.company_radar`

Creates a Deepline Native company radar data pipe and writes Deepline Native company event rows into Customer DB output tables.

### Executable examples

#### Track company job openings

```json
{
  "key": "job-openings",
  "tool": "deepline_native.company_radar",
  "payload": {
    "domain": "stripe.com",
    "radar_type": "company_job_openings"
  }
}
```

#### Track when a target account raises funding

```json
{
  "key": "stripe-funding",
  "tool": "deepline_native.company_radar",
  "payload": {
    "domain": "stripe.com",
    "radar_type": "company_funding_rounds"
  }
}
```

#### Filter new-hire tracking by title and department

```json
{
  "key": "exec-hires",
  "tool": "deepline_native.company_radar",
  "payload": {
    "domain": "stripe.com",
    "radar_type": "company_new_hires",
    "departments": ["Engineering"],
    "seniorities": ["Director", "Vice President"],
    "job_titles": "\"VP Engineering\" OR \"Head of Product\""
  }
}
```

### Outputs

| Stream                       | Customer DB table                                            | Meaning                                                                                                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `company_job_openings`       | `deepline_native.deepline_native_company_job_openings`       | Streams new job postings at a company into your warehouse and triggers plays.                                                                                                                                          |
| `company_promotions`         | `deepline_native.deepline_native_company_promotions`         | Streams internal promotions at a company into your warehouse and triggers plays.                                                                                                                                       |
| `company_mentions`           | `deepline_native.deepline_native_company_mentions`           | Streams news and web mentions of a company into your warehouse and triggers plays.                                                                                                                                     |
| `company_new_hires`          | `deepline_native.deepline_native_company_new_hires`          | Streams new hires at a company into your warehouse and triggers plays.                                                                                                                                                 |
| `company_reviews`            | `deepline_native.deepline_native_company_reviews`            | Streams new employer and product reviews of a company into your warehouse and triggers plays.                                                                                                                          |
| `company_social_posts`       | `deepline_native.deepline_native_company_social_posts`       | Streams new social posts from a company into your warehouse and triggers plays.                                                                                                                                        |
| `company_funding_rounds`     | `deepline_native.deepline_native_company_funding_rounds`     | Streams newly announced funding rounds the company raises, with the round and its size, into your warehouse and triggers plays.                                                                                        |
| `company_funding_references` | `deepline_native.deepline_native_company_funding_references` | Source article URLs for each company funding round, one row per reference.                                                                                                                                             |
| `company_social_engagements` | `deepline_native.deepline_native_company_social_engagements` | Streams reactions, comments and reposts by people and company accounts on the tracked company's own posts into your warehouse and triggers plays. The author\_\* columns describe who engaged, not who wrote the post. |

#### Fields

| Field             | Semantics                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `job_titles`      | Provider-facing title expression. Deepline validates its grammar and forwards it unchanged; it overrides departments and seniorities when present. Stored readback does not prove upstream matching or billing semantics.                                                                                                                                                                                                                                                                                                                                       |
| ↳ applies         | Only company_new_hires, company_job_openings, company_promotions, and company_social_posts_cxo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ↳ precedence      | job_titles overrides departments and seniorities.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ↳ grammar         | Double-quoted title terms joined with uppercase AND, OR, and NOT. Parentheses are not part of the documented grammar.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ↳ grammar example | `"VP" OR "Head of Sales"`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `departments`     | Persona department filter.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ↳ applies         | Only company_new_hires, company_job_openings, company_promotions, and company_social_posts_cxo; ignored when job_titles is present.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `seniorities`     | Persona seniority filter.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ↳ applies         | Only company_new_hires, company_job_openings, company_promotions, and company_social_posts_cxo; ignored when job_titles is present.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `updates_since`   | Use this only to request historical findings; it is not a query-time date filter. Omit it for a future-only start at provider creation. For new-hire and promotion radars, source dates are evaluated at calendar-month precision even though the exact submitted timestamp is preserved in the radar response, so Deepline rejects current-month values for those radar types. During initial engagement history, the parent post’s publication time sets eligibility; recurring engagement delivery uses when Deepline Native first discovers the engagement. |
| ↳ applies         | Calendar-month source-date precision applies to company_new_hires and company_promotions. The engagement timing rule applies to initial and recurring social-engagement delivery. company_funding_rounds compares each round's announcement date with the cutoff's UTC date; the type is in beta, so a historical start may miss some older rounds.                                                                                                                                                                                                             |
| ↳ grammar         | RFC3339 timestamp with Z or a numeric UTC offset; now or earlier and within five calendar years.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

#### Pricing, identity, and updates

- Pricing: Deepline pricing is selected by radar_type and returned by the live monitor contract. Provider spend is not exposed.
- Identity: The provider identity scope is radar_type plus domain. Separate Deepline monitor keys may use different effective payload configurations in that scope; an upstream 409 remains authoritative if the provider rejects a second resource.
- Update: A filter change replaces the upstream radar under the same Deepline monitor key and retains Customer DB rows.
- Backfill: Historical matching can arrive during the first 24 hours. A filter update does not request historical findings that would newly match.

#### Troubleshooting

- **job_titles is rejected:** Use "VP" OR "Head of Sales"; operators must be uppercase.

## `deepline_native.contact_radar`

Creates a Deepline-managed contact radar data pipe and writes provider-native contact event rows into Customer DB output tables.

### Executable examples

#### Track contact job changes

```json
{
  "key": "contact-job-changes",
  "tool": "deepline_native.contact_radar",
  "payload": {
    "profile_url": "https://www.linkedin.com/in/example",
    "domain": "stripe.com",
    "radar_type": "contact_job_changes"
  }
}
```

### Outputs

| Stream                       | Customer DB table                                            | Meaning                                                                                                                                                                                                                                                                          |
| ---------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contact_job_changes`        | `deepline_native.deepline_native_contact_job_changes`        | Streams job changes for a tracked contact into your warehouse and triggers plays.                                                                                                                                                                                                |
| `contact_social_posts`       | `deepline_native.deepline_native_contact_social_posts`       | Streams new social posts from a tracked contact into your warehouse and triggers plays.                                                                                                                                                                                          |
| `contact_social_engagements` | `deepline_native.deepline_native_contact_social_engagements` | Streams reactions, comments and reposts by people and company accounts on the tracked person's own posts into your warehouse and triggers plays. Use it to see who engages with a founder's or rep's posts. The author\_\* columns describe who engaged, not who wrote the post. |

#### Fields

| Field           | Semantics                                                                                                                                                                                                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `radar_type`    | Deepline contact radar output family. The selected value determines the derived output table.                                                                                                                                                                                                                 |
| `profile_url`   | LinkedIn profile URL of the person to track. For contact_social_posts and contact_social_engagements, the radar watches this person's own posts.                                                                                                                                                              |
| `domain`        | Company domain where the contact works. Required for contact_job_changes (the company the contact is tracked at).                                                                                                                                                                                             |
| `email`         | Contact email address, used alongside profile_url/full_name to seed contact_job_changes tracking.                                                                                                                                                                                                             |
| `full_name`     | Contact full name, used alongside profile_url/email to seed contact_job_changes tracking.                                                                                                                                                                                                                     |
| `updates_since` | Optional permanent radar starting point. Use an RFC3339 timestamp with a time zone to receive qualifying historical findings from that instant. Omit to start at radar creation. The timestamp must be in the past and within five calendar years. Historical processing can continue for the first 24 hours. |

#### Pricing, identity, and updates

- Pricing: Use the Deepline pricing returned by describe, check, or deploy --dry-run. Provider spend is not exposed.
- Identity: The provider resource scope uses radar_type, profile_url. Different effective payload configurations in that scope may be separate monitor resources; exact duplicates still conflict.
- Update: Use monitors update for a patch or deploy for a complete desired definition.
- Backfill: Existing Customer DB rows are retained; this capability does not promise provider backfill unless its provider documentation says otherwise.

#### Troubleshooting

- **Validation failed:** Correct the reported payload path, then run monitors check again.

## `deepline_native.industry_radar`

Creates a Deepline-managed industry radar data pipe and writes provider-native industry event rows into Customer DB output tables.

### Executable examples

#### Track industry mentions

```json
{
  "key": "ai-industry-mentions",
  "tool": "deepline_native.industry_radar",
  "payload": {
    "industry": "artificial intelligence",
    "radar_type": "industry_mentions"
  }
}
```

#### Track job openings in an industry

```json
{
  "key": "revops-job-openings-us",
  "tool": "deepline_native.industry_radar",
  "payload": {
    "industry": "revenue operations",
    "countries": ["United States"],
    "radar_type": "industry_job_openings"
  }
}
```

#### Track every new funding round

```json
{
  "key": "funding-rounds",
  "tool": "deepline_native.industry_radar",
  "payload": {
    "radar_type": "industry_funding_rounds"
  }
}
```

#### Track US and UK seed and Series A rounds

```json
{
  "key": "us-uk-early-funding-rounds",
  "tool": "deepline_native.industry_radar",
  "payload": {
    "radar_type": "industry_funding_rounds",
    "countries": ["United States", "United Kingdom"],
    "rounds": ["Seed", "Series A"]
  }
}
```

#### Track newly founded companies

```json
{
  "key": "new-companies",
  "tool": "deepline_native.industry_radar",
  "payload": {
    "radar_type": "industry_new_companies"
  }
}
```

### Outputs

| Stream                        | Customer DB table                                             | Meaning                                                                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `industry_mentions`           | `deepline_native.deepline_native_industry_mentions`           | Streams news and web mentions across an industry into your warehouse and triggers plays.                                                                                             |
| `industry_job_openings`       | `deepline_native.deepline_native_industry_job_openings`       | Streams new job postings across an industry into your warehouse and triggers plays.                                                                                                  |
| `industry_funding_rounds`     | `deepline_native.deepline_native_industry_funding_rounds`     | Streams newly announced funding rounds, optionally only from listed headquarters countries and round types, with the company and round size, into your warehouse and triggers plays. |
| `industry_funding_references` | `deepline_native.deepline_native_industry_funding_references` | Source article URLs for each funding round, one row per reference.                                                                                                                   |
| `industry_new_companies`      | `deepline_native.deepline_native_industry_new_companies`      | Streams newly founded companies and their founders into your warehouse and triggers plays.                                                                                           |

#### Fields

| Field           | Semantics                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `radar_type`    | Deepline industry radar output family. The selected value determines the derived output tables.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `updates_since` | Optional RFC 3339 timestamp with a UTC offset. Recommended for recent activity: choose a date weeks or months back. If omitted, most radars start at their exact creation time, not the start of today; even a post published one minute earlier is excluded. Initial checks may return no results; immediate updates are not guaranteed. New hires and promotions compare UTC calendar months, starting with the cutoff month (creation month if omitted). Contact job changes monitor detected changes, not historical job moves. Deepline stores the timestamp in UTC. It must be now or in the past, at most five calendar years old. The five-second clock-skew tolerance does not allow future scheduling. |
| `industry`      | Keyword or phrase that scopes the feed. Required for industry_mentions and industry_job_openings. Not accepted for industry_funding_rounds or industry_new_companies, which have no keyword.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `countries`     | Optional for industry_job_openings (the job's location) and industry_funding_rounds (the company's headquarters country) only: up to 5 countries, each a country name or two-letter code in any case, such as "United States", "us" or "Canada". Rejected for other radar types.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `rounds`        | Optional for industry_funding_rounds only: round labels to deliver, spelled exactly as listed, each at most once. Omit for every round. "Seed" does not include rounds labeled "Unknown"; list "Unknown" to receive them. With countries as well, a round must match both. Rounds that match no filter are neither delivered nor charged.                                                                                                                                                                                                                                                                                                                                                                        |

#### Pricing, identity, and updates

- Pricing: Use the Deepline pricing returned by describe, check, or deploy --dry-run. Provider spend is not exposed.
- Identity: The provider resource scope uses radar_type, industry. Different effective payload configurations in that scope may be separate monitor resources; exact duplicates still conflict.
- Update: Use monitors update for a patch or deploy for a complete desired definition.
- Backfill: Existing Customer DB rows are retained; this capability does not promise provider backfill unless its provider documentation says otherwise.

#### Troubleshooting

- **Validation failed:** Correct the reported payload path, then run monitors check again.

## `vector.visitor_events`

Ingest Vector webhook events (contact.visited and any other subscribed event type) after you add the Deepline callback URL to a live Vector segment.

### Executable examples

#### High-intent website visitors

```json
{
  "key": "vector-high-intent-visitors",
  "tool": "vector.visitor_events",
  "payload": {}
}
```

### Outputs

| Stream   | Customer DB table       | Meaning                                                                 |
| -------- | ----------------------- | ----------------------------------------------------------------------- |
| `events` | `vector.visitor_events` | Vector webhook events delivered to Deepline; event_type names each one. |

#### Pricing, identity, and updates

- Pricing: Use the Deepline pricing returned by describe, check, or deploy --dry-run. Provider spend is not exposed.
- Identity: This monitor uses the provider capability identity declared by Deepline.
- Update: Use monitors update for a patch or deploy for a complete desired definition.
- Backfill: Existing Customer DB rows are retained; this capability does not promise provider backfill unless its provider documentation says otherwise.

#### Troubleshooting

- **Validation failed:** Correct the reported payload path, then run monitors check again.
