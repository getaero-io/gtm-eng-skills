# Writing a Play people can inspect

Draw a Play as a state machine: boxes bound to statements, edges named for
outcomes. A run lights up its path. Syntax: `deepline plays --help --verbose`
(Diagram).

## Template

This inbound-routing Play shows the shape; it is not the only kind of Play.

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
import { definePlay } from 'deepline';

const TERRITORY_REPS: Record<string, string> = { US: 'Christian', GB: 'Saf' };

export default definePlay(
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

## Rules

1. Write for a fifth grader. Every word a person reads (titles, decisions, arm
   labels, field names, status text) says what the Play does for
   them, not how: no tool or provider names, no code, SQL or Mermaid terms.
   Title a step in about 6 words ("Find the person's work email", "Score how
   well the company fits", "Find open time on the calendar", "Write the first
   email"); title a
   decision as the business question.
2. The output is the product: the run table shows each returned field as a
   column. Lead with the answer to the question the person asked. Return a
   flat object of named, plain values, never a nested object, raw tool
   response or internal score, code or flag. Every field has a value or a
   plain reason, never a silent null. Put the key fields first and list them
   in `show:` on the return box.
   - Enrichment: `{ person: {…}, raw: {…} }` becomes
     `{ workEmail, title, company, linkedinUrl, source }`.
   - Scoring: `score: 0.73, tier: "B2"` becomes `fitScore: 73`,
     `fit: "Good fit"`, `why: "200–500 employees, uses Salesforce"`.
   - List building: named columns, plus `found: 240`, `skipped: 12`, `why`.
   - Outreach: `{ draft: {…}, meta }` becomes `{ subject, firstLine, sentTo }`
     and `status: "Draft — not sent"`.
   - Booking: `adjacent: 2` becomes `meetingTime: "Thu Nov 19, 10:30 AM ET"`
     and `status: "Preview — not booked"`.
3. Trace the code before drawing edges. Start with the default path. Check
   every early return, guard, empty batch, loop and `continue`. Each edge
   must be possible in that order. Draw decisions with labeled outcomes when
   they explain why the run produced a different result or took an action.
4. Give the overview one box per outcome a teammate needs to inspect. Short
   Plays usually need about five to eight boxes. Put repeated work inside
   its own stage and summarize it with values such as requested, completed,
   and skipped. Keep per-record checks in that stage unless the reader
   needs to inspect a record's decision. A guarded child Play can run zero
   or many times. Show the loop once as an optional stage. When the child
   link matters, put its bound call inside the stage. Branch only from a
   bound decision and let the skipped path join the next stage.
   Leave the Play's behavior and result schema intact when adding a diagram.
5. Bind each box to the statement that produces its value. An exposed
   decision arm can bind a value in that arm or a `runIf` column with
   `arm:"run"` or `arm:"else"`. Use `type:"play"` on the bound child call,
   `type:"dataset"` on a dataset statement, and `class … sketch` for
   explanatory boxes without execution. Keep a decision in the subgraph
   that holds its arms and label edges that leave it.
6. For Start, use `%% @input show:"…"`. For a compound step output, choose
   two to four meaningful values with `show:"a,b.c"`. Prefer an account,
   outcome, reason, or named count. For a large collection, show its count
   or dataset link so readers can decide whether to open it. Bind each
   terminal path to its actual return and put the useful fields first.
7. Walk the default and skipped paths against the source. When API validation
   is in scope, run `deepline plays check <file>`. When execution is in
   scope, use `deepline runs list --play <name> --steps` to confirm which
   arms ran and inspect the values a teammate will see.

## Before you finish: read the real run

When execution is in scope, read a representative run as the person who asked: in one glance,
can they see what was found or decided, for whom, whether anything was done or
is only a preview or draft, and why when not obvious? If not, rename and
flatten the outputs until they can. A clean check is not enough.
