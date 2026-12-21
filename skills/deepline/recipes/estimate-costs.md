---
name: estimate-costs
description: 'Estimate what GTM work costs on Deepline, compare it with another vendor, or check a cost table someone sent. Use for "what would 1,000 emails cost", "how much for 500 phone numbers", "budget for this list", "which plan do we need", "is Deepline cheaper than X", a competitor quote or plan, or a pricing table. Prices every step the work performs, per usable result, at the rate the customer pays, as a range with its assumptions. For Clay tables and workflows, use the Clay conversion recipe.'
---

# Estimate Costs

Cost question gets this answer. Replaces the skill's results format. No paid runs.
Last step before replying: step 9.

## Answer

```markdown
**$<low>-<high>/month ($<low>-<high>/year). Mostly <biggest cost>.**

| Get                                | Each          | Month         |
| ---------------------------------- | ------------- | ------------- |
| <n> <result, e.g. checked mobiles> | $<low>-<high> | $<low>-<high> |
| <n> <next result>                  | $<price>      | $<amount>     |
| Plan: <name> (<limit>)             |               | $<net fee>    |

**What <result> runs** (the Play's steps, from its code, in order):

| Step                              | Runs when                      | Price per billable unit             |
| --------------------------------- | ------------------------------ | ----------------------------------- |
| 1. <source, e.g. QuickEnrich>     | every contact                  | $<rate> per <unit>                  |
| 2. <source, e.g. Wiza>            | step 1 found none              | $<rate> per <unit>                  |
| <n>. <each later source, own row> | <its condition>                | $<rate> per <unit>                  |
| Check (<tool>)                    | <when the check runs>          | $<rate> per <unit>                  |
| **All steps**                     | <estimated or observed volume> | $<total>, $<each> per usable result |

- **Assumes:** <start point>, <yield>, <guessed volumes>.
- **Unknown:** <biggest>.
- **Cheaper:** stop after <step>, about $<amount>/month for <volume>, fewer found.
- **Billing unit** — <what each charge counts and when it applies>.

Shareable sheet, or test on <n> contacts capped at <credits> credits?
```

- "What runs" table for each result a Play gets from several steps. Every paid step in the code, in order: sources, checks, lookups, child Plays. Name each. Never "later sources" or "more steps".
- "Runs when" = the code's condition (`runIf`, a setting like `require_mobile`, "earlier steps missed"). No invented percentages needed.
- Price the cheaper option using the steps and volumes that remain, including required checks. Apply plan terms to the new usage.
- Bullets: fragments, 12 words max. No sentences. No method talk.
- Price per usable result, not per contact tried.
- Ranges. Round monthly estimates to the nearest \$50. Keep enough precision to show sub-cent rates and distinguish close quotes.
- Always end with the question.
- Vendor compare: add this table after the first, then a **Verdict** bullet per kind of price:

  | Get                     | Deepline          | <Vendor>             | <Vendor> runs                 |
  | ----------------------- | ----------------- | -------------------- | ----------------------------- |
  | <n> <result>            | $<amount>         | $<amount> or unknown | <its sources, checked or not> |
  | Plan fee, owed monthly  | $<fee>            | $<fee>               | <plan, credits>               |
  | **Month** / quiet month | $<total> / $<min> | $<total> / $<min>    |                               |
  - **Verdict, published:** <who> cheaper by $<x>, or "unknown until <missing price>".
  - **Verdict, volume:** <who> cheaper by $<x>; Deepline cheaper below <volume>.

## Numbers

1. **Price what they get.** Usable results: checked mobile, verified email, one alert. Guess missing volumes, say so, don't ask.
2. **Play = code, many paid steps.** `describe` shows one average only. Price the version the user means. For a published Play, read `deepline plays get <play> --live --source --out ./<play>-live/`. Replace `--live` with `--working` for a draft or `--revision <n>` for a specific revision. Use a separate directory for each version. Omitting the selector reads the working copy. Read each `.step`, its `tool:`, child Plays, `runIf`. `deepline describe <tool>` for each price. Check whether unsuccessful attempts incur a charge.
3. **Use each step’s billing unit.** Multiply the rate by the requests, inputs, returned records or checks billed at that step. One input can return several paid records. Include only the volume reaching each fallback. For Plays, check `deepline billing compute` for included usage and rates. Include billable compute once or say it remains unestimated. Divide total usage cost by distinct usable results. If none qualify, report spend and zero yield. Keep observed averages separate from limits.
4. **Yield = range.** Varies by list. Nothing better? Use:
   - Work email (name + domain): 65-85%
   - Checked mobile (name + company or LinkedIn): 70-85%

   Checked mobile: 70-85% unless you measured lower on their list. A Play's description alone (e.g. "about 60%") never moves it below 70%; mention it. Inside a Play: first source ~10-35%, main source brings total to ~55-65%, each later +5-10 points, ~85% pass the check. Assumed numbers fine; label them. Never drop a table for it.

5. **Plan.** `deepline billing plans`: fees, included usage. Limits, top-up bonus: [deepline.com/pricing](https://deepline.com/pricing). Cheapest plan that fits. Month = fee + usage above included usage, never below the fee. Net fee row = that month minus the usage rows.
6. **Cheaper.** Stop after early sources. Skip unneeded check. Only rows missing data. Own provider keys. Annual. Top-up.
7. **Vendor compare.** Match what they deliver, then the kind of price.
   - Their headline price: one source or several? Checked or not? Read their docs and price pages, not just the headline.
   - One unchecked source vs our checked steps: not the same product. Match it: their source's share of usable results, their other sources for the rest, plus a check.
   - A price you can't find (page blank, slider, "contact us"): write unknown, ask for it. Never use a cheaper row in its place.
   - Published vs published, volume vs volume. Never our volume terms vs their list price, or the reverse. Name their price used; call it a quote.
   - Credit plan: the fee for the plan that covers the month's credits, owed even unused. Never credits x rate. Give quiet month and break-even volume.
   - Verdict only from matched rows. A row still unmatched: verdict says what it depends on.
8. **Test.** Offer a capped test. It's paid: wait for yes.
9. **Write.** Numbers done? Print the template again, then fill every row of it:
   `sed -n '/^## Answer/,/^## Numbers/p' <path you read this recipe from>`
   Reply with the filled template only: every table, every bullet, the question.
   Don't know a share? Not needed. Never drop a table.
