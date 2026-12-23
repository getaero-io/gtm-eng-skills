---
name: play-diagram-quality
description: 'Draw or repair a Play diagram, trace decisions and child calls, or resolve diagram issues in plays check. For a source review, work from the supplied files.'
---

# Draw a Play diagram people can inspect

[Trace the code](#trace-the-code) · [Route a lead](#route-a-lead) ·
[Show repeated work](#show-repeated-work) · [Check the result](#check-the-result)

## Trace the code

For a diagram-only request, edit only the `/** @mermaid … */` block and
standalone `// @mermaid-node` comments. Copy every other line verbatim,
including callbacks, braces, imports and dataset options. Use the existing
statements as your outline. Reuse their IDs and loop membership. If a
value would require a code change, explain it in the bound step's label
or report the missing trace separately. Never refactor to fit the drawing.

1. Start with the answer the reader needs. For a new Play, return named
   fields such as `owner` and `why`, or `workEmail` and `source`. Distinguish a
   draft or recommendation from an action the Play takes.
2. Start with the result and trace back to the decisions that explain it.
   Give each outcome a short title in the reader’s language. Aim for six
   words, at most 48 characters. Put supporting values in `show:`.
   Group related calculations under the statement that produces their
   result. Follow imported helpers to each distinct call site. Give each database
   read, write, provider action and child Play its own bound step. Use a
   verb and object like “Load accounts” or “Save replies”. Name the provider
   and action when known. Keep separate calls to the same tool distinct.
   A loop revisits one call site. Never invent one node per row.
   Trace actual control flow. File order alone cannot establish a dependency.
   An entry has no predecessor. Never point a step to itself by default.
   Leave unconditional edges unlabeled. Replace “If needed” with the actual
   condition or omit it when unknown. Preserve early exits and skips.
   A run visit proves the statement ran. Only a scoped ledger or an explicit
   table query can establish which records are currently in a state.
   Use a decision only when the code takes different paths. Ask a short
   question and label the exits with distinct answers. Keep the decision
   and its arms together. A calculation that always runs is one step,
   even when its result can be zero.
   Separate the guard for a lookup from the test for using its result.
   When both paths compute `primary || fallback`, rejoin them at one
   step that names the preference. Check an empty result and a skipped
   lookup separately. A step that always runs belongs after the join.
   Describe a helper’s internal guards in its label or on an edge. Show
   which errors stop work, which allow it to continue and what returns.
3. Start a separate `/** @mermaid` block above the imports. Place each
   `// @mermaid-node` directly above the statement it describes.
   For a state or transformation, optionally add one supported icon, e.g.
   `// @mermaid-node waiting match:"outcome.state=waiting" lucide-icon:"clock-3"`.
   Keep provider logos automatic. Check support with `plays check`.
   Use exact variable or column names for `in:` and the finished `out:` it
   produces. Bind each return with `out:"$output"`. For an object, select two
   to four useful fields with `show:`. Use `%% @input show:` for the start.
   Match each box ID to one marker before adding another box. Put a
   condition or outcome on the edge if it has no separate statement.
   Reserve `class <id> sketch` for steps outside the file. A sketch has no
   run trace and cannot also be bound. A subgraph needs no marker.

## Route a lead

A known owner wins. Only unowned leads reach the territory decision.

```ts
/** @mermaid
flowchart TD
  %% @input show:"company.domain,company.country"
  lead[Clean up the form lead] --> owned
  subgraph rules["First matching rule wins"]
    owned{Account already owned?}
    owned -->|Yes| keep[Keep the account owner]
    owned -->|No| territory{Headquarters in a rep's territory?}
    territory -->|Yes| rep[Assign the territory rep]
    territory -->|No or unknown| review[Send to the review queue]
  end
  keep -->|Account owner| done[Return the owner and why]
  rep -->|Territory| done
  review -->|Review| done
*/
import { defineWorkflow } from 'deepline';

const TERRITORY_REPS: Record<string, string> = { US: 'Alex', GB: 'Sam' };

export default defineWorkflow(
  'route-inbound-lead',
  async (
    ctx,
    input: {
      crmOwner?: string | null;
      company: { domain: string; country?: string | null };
    },
  ) => {
    // @mermaid-node lead in:"input" out:"lead" show:"domain,country"
    const lead = {
      domain: input.company.domain.toLowerCase(),
      country: input.company.country?.toUpperCase() ?? null,
      crmOwner: input.crmOwner ?? null,
    };

    // @mermaid-node owned type:"decision" in:"lead.crmOwner" out:"isAccountOwned"
    const isAccountOwned = lead.crmOwner !== null;
    let routing: { owner: string; why: string };
    if (isAccountOwned) {
      // @mermaid-node keep in:"lead.crmOwner" out:"kept" show:"owner,why"
      const kept = { owner: lead.crmOwner!, why: 'Already owns the account' };
      routing = kept;
    } else {
      // @mermaid-node territory type:"decision" in:"lead.country" out:"territoryRep"
      const territoryRep =
        lead.country === null ? null : (TERRITORY_REPS[lead.country] ?? null);
      if (territoryRep !== null) {
        // @mermaid-node rep in:"territoryRep" out:"assigned" show:"owner,why"
        const assigned = { owner: territoryRep, why: `Covers ${lead.country}` };
        routing = assigned;
      } else {
        // @mermaid-node review in:"lead.country" out:"queued" show:"owner,why"
        const queued = {
          owner: 'Review queue',
          why: 'No rep covers this lead',
        };
        routing = queued;
      }
    }

    // @mermaid-node done in:"routing" out:"$output" show:"owner,why"
    return routing;
  },
);
```

## Show repeated work

Connect a dataset to a `subgraph` for one row. Draw the computed columns
inside it. For existing code, bind every computed column except those
already in `undrawnColumns`. When writing a new Play, list the columns
you intentionally omit in `undrawnColumns` on that dataset's `.run()`.
Here the reader sees the flag while the intermediate count stays in the data.

```ts
/** @mermaid
flowchart TD
  accounts[Accounts] --> loop
  subgraph loop["For each account"]
    review[Flag accounts needing review]
  end
  loop --> done[Return all accounts with review flags]
*/
import { defineWorkflow } from 'deepline';

export default defineWorkflow(
  'review-accounts',
  async (ctx, input: { rows: { domain: string; contacts: string[] }[] }) => {
    // @mermaid-node accounts type:"dataset" in:"input.rows" out:"accounts"
    const accounts = await ctx
      .dataset('accounts', input.rows)
      .withColumn('contactCount', (row) => row.contacts.length)
      // @mermaid-node review out:"needsReview"
      .withColumn('needsReview', (row) => row.contactCount === 0)
      .run({
        key: 'domain',
        description: 'Flag accounts with no contacts.',
        undrawnColumns: ['contactCount'],
      });

    // @mermaid-node done in:"accounts" out:"$output"
    return { accounts };
  },
);
```

For a guarded child call, show the optional stage once. Put the bound
`type:"play"` call inside it and let the skipped path rejoin the next
stage. For a `runIf` decision, mark one arm with `arm:"run"` or
`arm:"else"` so the trace can identify the branch.

## Check the result

- For a diagram edit, compare the original and revised files with just
  the diagram comments removed. Reject any other difference. Recheck
  every box ID, marker, input and output against the original statements.
- Trace one concrete input through each exit, including skipped work and
  empty batches. Check guards and `continue`. Follow the code and the
  diagram separately. Check that both reach the same actions and result
  for the same reason. If different exits immediately lead to the same
  box, check whether a step is missing or the decision is unnecessary.
- Count the characters in long titles. Shorten any over 48 without losing
  the condition or outcome. For source-only work, stop after this review.
  When API validation is in scope, run `deepline plays check <file>` and
  read the diagram warnings even on a valid result.
- When writing new code that destructures an array, bind the whole array
  first, e.g. `out:"results"` on `const results = await loadRows()`, then
  destructure on the next line. The array has no properties named after
  the variables in `const [first, second] = results`.
- For missing columns, compare all computed names with the loop's `out:`
  bindings in one pass. Move misplaced nodes into the loop. Report stale
  `undrawnColumns` entries separately. `show:` cannot bind a column.
- When execution is in scope, inspect a representative run's steps. Check
  which arm ran and whether the reader can see who was affected, what
  happened and why. An empty result should explain what was skipped.
