# GTM Source Selection

Choose sources for the user’s GTM question and verify their usefulness with a scoped pilot.

### 1. Provider Strategy And Waterfalls

- Start with community evidence from Reddit/X for pain, coverage complaints, and current vendor sentiment.
- Use web/docs only to verify vendor claims and pricing.
- Translate into Deepline provider routing: direct provider, waterfall, or gap.
- Always distinguish "lead source" from "contact enrichment" from "verification"; many bad workflows blur these.

Implication for `/deepline-research`: provider strategy output must include coverage basis, cost basis, expected miss patterns, and fallback order.

### 2. Contact Enrichment And Identity Resolution

- LinkedIn search/scrape is often the identity anchor, but not sufficient.
- Small companies and non-US targets frequently miss in large B2B databases; search/web/registry fallback matters.
- Same-name and stale-role failures are common enough to be a first-class gate.
- Email guessing without identity validation creates wrong-person risk.

Implication: pre-research must require identity evidence fields, not just returned contact fields: current company, current title, work-history corroboration, source URL, and validation status.

### 3. Public Records And Niche Datasets

- The strongest GTM datasets are often vertical public records: permits, licenses, inspections, deficiencies, business registries, county records, public ownership, and event attendance.
- Social/community results are useful because they reveal that a dataset exists, not because the posts are final evidence.
- Government/open-data datasets need fetch/download/normalize/join steps before enrichment.

Implication: `/deepline-research` should promote "dataset lead discovery" as a source family and ask whether a public registry can be materialized before defaulting to generic company databases.

### 4. Signals, Scoring, And Propensity

- Public buying signals are useful when they can be tied to a dated event: hiring, funding, launches, job posts, regulatory changes, intent-like behavior, ads/audience membership, or product usage.
- Private data decides whether the signal is predictive: won/lost accounts, conversion, pipeline, usage, and expansion history.
- Backtesting needs historical CRM/warehouse data, not just a prompt.

Implication: source plans for scoring must include both public signal retrieval and private outcome labels, with join keys and a validation split/backtest plan.

### 5. CRM, Workflow, Warehouse, And Product Usage

- CRM should not be only an output destination. It is a private evidence source: lifecycle, owner, stage, activity, field history, source attribution.
- Warehouse/product usage/workflow runs are often the real truth layer for PLG and expansion.
- Call transcripts, Slack/email, and workflow outputs are useful when converted into dated, attributable signals.

If CRM, warehouse, or workflow data would improve the answer, identify the minimum useful fields and confirm that the user wants the source included.

### 6. Custom Language, Messaging, And Community Language

- X/LinkedIn/Reddit/YouTube are strongest for language, objections, proof points, hooks, and examples.
- Sales calls, reply emails, CRM notes, support threads, and win/loss notes are the strongest private-language sources because they preserve the buyer's exact words and outcome context.
- These sources are weaker for durable facts unless corroborated by docs, product pages, official sources, or datasets.
- Engagement counts help rank messaging patterns, but should not become factual proof.

Implication: split "market language" from "verified dataset/source" in the output, and produce structured language assets when requested: pain phrases, objection language, category terms, hooks, subject lines, opener snippets, CTA language, and account/persona-specific personalization fields.

Custom language workflow:

1. Gather exact phrases from public community and private customer sources.
2. Cluster them by persona, pain, objection, desired outcome, and maturity stage.
3. Preserve representative verbatim snippets with source context.
4. Rewrite into target channel formats only after the evidence table exists.
5. Return both evidence columns and generated copy columns so the workflow can be rerun.

## Turning a discovered dataset into a workflow

1. Use community discussions and web search to discover a dataset or modeling approach.
2. Verify the dataset with the publisher, then materialize a scoped sample.
3. Test the scoring or filtering rule against known examples.
4. Enrich approved account and contact records where it helps the task.
5. Propose how the verified results could feed the user's workflow, including effects and approval required for activation.

## Source Families To Prioritize In Deepline

- Reddit comments/threads: pain language, niche datasets, practitioner failures.
- X/Twitter: current practitioner tactics, dataset/paper pointers, named operators.
- YouTube/TikTok/Instagram transcripts and captions: phrasing, examples, demos, creator framing, objections, and hooks.
- Web/news/docs/GitHub: official docs, repos, public data inventories, pricing pages, API docs.
- General scraping actors: pragmatic route for LinkedIn, social scraping, and odd public web datasets when native tools are missing.
- Public records and open government data: datasets with reliable industry-specific identifiers and attributes.
- CRM/warehouse/product/workflow data: private truth layer for scoring and activation.
- Contact, enrichment, and verification tools, and LinkedIn data.
- Campaign activation: sequencer, marketing-automation, and CRM actions where relevant.

## Add To Every GTM Pre-Research Plan

Before choosing providers, answer:

1. What public/community source can reveal hidden datasets or unusual signals?
2. What private dataset proves the signal matters?
3. What registry/API/source can be materialized into rows?
4. What contact/enrichment path reaches the right buyer after scoring?
5. What activation surface receives the result?
6. What cost/coverage probe validates the plan before scale?
7. What exact buyer/community/customer language should be preserved for messaging or personalization?
