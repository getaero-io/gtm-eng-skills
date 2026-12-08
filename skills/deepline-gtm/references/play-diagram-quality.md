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
3. Draw the business logic, not the code: every rule that can change the
   outcome is its own decision box, bound to the value its
   `if` reads, with one labeled edge per outcome, including else and unknown.
   Never hide a deciding `if`, threshold or lookup in a helper.
4. Name bound values for what they mean (`isAccountOwned`, not `x`): the run
   view shows them. One entry; every path ends at the box bound to the return.
5. Give each arm its own bound `const`; for a per-row choice, its own
   `runIf` column (`arm:"run"`, `arm:"else"`):
   `.withColumn('tier_1', { run: () => 'tier 1', runIf: (row) => row.is_tier1 })`.
6. Put a decision inside the subgraph that holds its arms; label every edge
   leaving a subgraph. At most 8 arms per decision and 12 boxes per view; a
   folded subgraph counts as one.
7. `class … sketch` only for things no statement runs. Bind child Plays as
   `type:"play"` and `deepline.csv(…)` or `deepline.dataset(…)` statements as
   `type:"dataset"`. An object box names what readers see with `show:"a,b.c"`;
   `%% @input show:"…"` does the same for Start.
8. `deepline plays check <file>` must be clean.
   Warnings never block publish or run. Confirm the path with
   `deepline runs list --play <name> --steps`: each decision shows its arm,
   and a per-row decision shows each arm's row count.

## Before you finish: read the real run

Run the Play once and read its output as the person who asked: in one glance,
can they see what was found or decided, for whom, whether anything was done or
is only a preview or draft, and why when not obvious? If not, rename and
flatten the outputs until they can. A clean check is not enough.
