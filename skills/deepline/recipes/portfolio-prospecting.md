---
name: portfolio-prospecting
description: 'Find companies backed by a specific investor or accelerator, then find contacts and build personalized outbound.'
---

# Portfolio/VC Prospecting

## Core insight: VC portfolio data is public

Every major VC and accelerator publishes its portfolio online. Fetch that page and extract company names from it: this is faster, cheaper, and more complete than discovering them through Deepline search tools.

## Routes that miss

Investor filters on generic prospecting databases return irrelevant companies. Finding people first and then checking their investor mostly misses. Verifying the investor per row with `deeplineagent` is too slow for a list.

## Proven approach

**Step 1: Get the company list from the VC's public portfolio.** Common URLs: YC (`ycombinator.com/companies`), a16z (`a16z.com/portfolio`), Sequoia (`sequoiacap.com/our-companies`), Greylock/Benchmark (`/portfolio`).

```bash
curl -sS "https://www.ycombinator.com/companies" -H "Accept: text/html" -o $WORKDIR/yc_page.html
```

If the page is JavaScript-rendered, find a page-extraction tool and give it the URL and what to extract:

```bash
deepline search "JavaScript-rendered portfolio page URL -> company names and website domains"
```

**Step 2: Filter to companies hiring your target role (optional).**

Search the accelerator's job board for the role with a web search tool
(`deepline search "search query -> web results"`), for example `GTM Engineer site:ycombinator.com`.

For per-company filtering across the whole list, add this as a column in a custom play (`deepline plays --help`).

**Step 3: Find contacts at each company.**

Put the companies in a CSV and run `prebuilt/company-to-contact-batch` over it for the
target role; `deepline describe prebuilt/company-to-contact-batch` shows its columns.
At small startups a strict title often returns nothing because the role is not
hired yet: pass broader `roles` that fit the offer and pick the closest match.
Leaving `roles` out searches for sales and marketing leaders instead.

**Step 4: Find emails via waterfall.**

Run `prebuilt/person-to-email-batch` over the contacts: each row tries its LinkedIn profile
first, then name and company domain.

**Step 5: Generate personalized email copy** with `deeplineagent` and `jsonSchema`. If the row still needs fresh web lookup, do that in the same `deeplineagent` step or in a separate research pass first, within the authorized scope. For a new large batch, use a CSV-aware 2-3-row pilot before scaling; do not duplicate a small supplied Play.

Use guidance in [writing-outreach.md](../writing-outreach.md)
