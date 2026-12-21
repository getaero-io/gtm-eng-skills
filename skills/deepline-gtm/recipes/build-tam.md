---
name: build-tam
description: 'Build a Total Addressable Market list: size the audience, source companies from ICP filters, then find contacts at those companies at scale.'
---

# Build a TAM List

Use this for requests like "build a TAM or list from ICP filters, then pull contacts at scale", "we sourced 935K leads and need the last 65K", or "we exhausted most strategies and need new lead-sourcing channels".

Each step says what to get. Find the tool or prebuilt play for it with `deepline search "<input you have -> result you need>"`, then read its filters and price with `deepline describe <tool>` or `deepline describe <play>`.

1. **Write the ICP as filters.** Industry or category, headcount range, geography, funding stage, technology, hiring signal. Note the target count and which filters are hard requirements.
2. **Check for a known source first.** When the companies are listed on a page you can name, such as a portfolio, a directory, a registry, or a conference site, extract that page instead of reconstructing it from searches.
3. **Size the audience before pulling rows.** Use a count tool, or run the search with a limit of 1 and read the total. If the total looks surprising, check the filters, source coverage and whether the count represents distinct companies.
4. **Source companies first, then people.** Run a structured company search with the ICP filters. Check enum-like values such as industry names and regions against the tool's autocomplete or described enum before a full search, because a guessed value returns nothing without an error. Read a small sample for fit, then pull more than the target when you expect rows to drop out later.
5. **Fill gaps from a second, independent source.** Use exact company IDs to collapse repeated source rows. A shared company domain retrieves review candidates; filter other company-name candidates by lexical overlap or generated acronyms, then use Jev through `ai_evaluate` to judge variants and entity context before consolidating records. Keep subsidiaries, brands and locations separate when the chosen account unit requires it. When database-style search returns little, as it does for pre-revenue startups, niche verticals, and many non-US markets, switch to web search or a local-business search instead of widening the same filters. Resolve a missing domain from the company's official site, never from the spelling of its name.
6. **Find people at those companies.** `prebuilt/company-to-contact` returns the role-matched contacts at one company (3 by default, up to 10 with `limit`), and its `-batch` form takes a CSV. For a broad function, search with one or two function keywords plus seniority instead of guessed exact titles, which miss real ones. For nuanced roles at named companies, follow `find-qualified-titles.md`. Prefer a people search that returns full names and LinkedIn URLs in one pass, even when it takes one company per call. A masked preview search (obfuscated last names, no profile URL or company domain) takes many companies per call but only defers the work: every row then needs a second lookup by partial name.
7. **Add contact data only to the rows you keep.** Emails and phones go through the prebuilt batch plays named in the skill's working rules.
8. **Check progress against the request.** Pilot the Play on a small slice and check the cost before scaling up. Count what the user requested, such as distinct companies or people. Use the same identity key after each batch and count only those meeting every hard requirement. Reuse fields you already verified. When overlap rises, compare the cost of another page with a different allowed source. For a fixed target, stop when that count reaches the target. For an exhaustive request, report which sources you covered and where coverage ends. If the budget runs out, explain the shortfall.

```bash
deepline search "ICP filters -> count of matching companies or people, before pulling rows"
deepline search "ICP filters (industry, headcount, country, funding stage) -> matching companies with domains"
deepline search "company domains -> people in a function at director level or above"
```
