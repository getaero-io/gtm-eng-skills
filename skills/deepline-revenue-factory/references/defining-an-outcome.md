# Defining an outcome

How to refine a draft once its sources are connected, and the shape of a Play proposal. Tool, Play and provider names change, so find current ones with the commands below.

## 1. Number

Write the number as `counted ÷ out of`, for a population, over a period. A vague "grow X" becomes, say, expansion revenue closed per quarter from accounts that were customers at its start. Check the definition against the data before asking for a target.

## 2. Data

Break the number one level deep into steps that multiply or add back to it, each a count you can read. For each step: what is counted, where it is first recorded, which field splits it into segments, and what changes before the number does.

## 3. Systems

| Data                                          | Kind of system        | Find the tools                                                   | Read it                                                                                                       |
| --------------------------------------------- | --------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Accounts, contacts, deals, plan, renewal date | CRM                   | `deepline tools list crm`                                        | Synced CRMs: `deepline integrations sync status`, then `deepline db query`. Others: the provider's list tools |
| Sends, deliveries, opens, replies, sequences  | Sequencer             | `deepline tools list outbound_tools`                             | The provider's campaign analytics tools                                                                       |
| Product usage, seats, invoices, revenue       | Warehouse or database | `deepline tools list data_warehouse`                             | The deepline-analytics skill                                                                                  |
| Calls and meetings                            | Call recorder         | `deepline tools list meeting_intelligence`                       | The provider's list tools                                                                                     |
| Tickets and conversations                     | Support or chat       | `deepline tools list messaging`                                  | The provider's list tools                                                                                     |
| Anything Deepline has no integration for      | Export                | `deepline search "<what to read>"` returns nothing that reads it | Ask for a warehouse table that carries it, or a CSV                                                           |

Billing, product analytics and support data usually arrive through the warehouse: ask where usage and invoices land.

Keep the provider ids from setup for the file's `feedbackLoop`. Only systems on the person's own account or key belong there (a provider Deepline also offers, such as a warehouse, counts once they connected it with their own key or account), or `customer_db` for this workspace's tables or `deepline` for this workspace's Play runs (a number like Play reliability); a provider this workspace reaches only through Deepline's account is refused. A CSV has no provider id: record its source and export date so the baseline can be repeated.

## 4. Read

A source counts when one query returns a real row count for its step. Run `deepline describe <tool>` before `deepline run <tool> --input '<json>'`; Deepline charges no provider fee for reads on the person's own connection, though that provider may bill them and compute fees can still apply. For SQL, list the tables first (`deepline db query --sql "select table_schema, table_name from information_schema.tables"`): a table with zero rows is not readable yet. A step with no readable source is dropped from the tree (say what is then unknown) or waits for its connection.

## 5. Baseline and gap

State the number, the period, both counts and the query, then the gap both as a rate and as a count:

> 4.1% today (197 ÷ 4,820, last 4 weeks). Target 7%. Gap 2.9 points: about 140 more on the same volume.

Under about 30 events in the numerator, say the number is too noisy to steer by and lengthen the period.

For a fixed goal, write `<target> of <population> by <date>`. For ongoing improvement, state the direction, measured starting value and review cadence. For automated readings, set `measure` to the published measurement Play and cadence (`play` and `every`). For manual readings, omit it and keep the query with the baseline. A number whose source is not connected yet is a task, not a key result.

Guardrails are only the ones the person names, in their words; propose none. Every `ask:` gate makes the bot stop and ask before it acts, so warn them once, in one line, that it will be frustrating to use, then write what they choose.

## 6. Levers

1. Measure every step, overall and by each segment the data has. Count each step inside the chain and on its own: work done outside the chain is a loss too.
2. Rank the losses: the step or segment furthest below the rest, weighted by volume.
3. For each of the top two to four, write a lever:

   | Part     | Content                                                                                                       |
   | -------- | ------------------------------------------------------------------------------------------------------------- |
   | Evidence | The counts that show the loss, and the query                                                                  |
   | Change   | What would be done differently, and to which rows                                                             |
   | Effect   | Estimated movement in the key result, labelled as an estimate, with the arithmetic and its basis              |
   | Cost     | Dollars (`deepline plays cost <play>`, or `deepline run <play> --input '<json>' --dry-run`) and people's time |
   | Noticed  | What a customer or prospect would see                                                                         |
   | Check    | The count that shows within one check-in whether it worked                                                    |
   | Play     | The Play that carries it: one found with `deepline search`, or "to draft"                                     |

4. An estimate's basis is a better segment in the same data, a past change in the same account, or a stated assumption: name which. Label an estimate from a small sample as thin, and take the low end when the basis differs from the rows the lever changes. With no basis, say the data is too thin and propose an experiment sized to tell (moving-the-number.md, "Experiments") instead of a number.
5. Add the estimates and compare with the gap. If short, say by how much and offer a lower target, a later date or a lever outside the data. "Not reachable from these levers" is a valid result. Thin data that clears the gap: proceed, and check after the first cycle.
6. The table is your working, not the message. A chosen lever's task reads `"Lever: <change>. Expect: <effect> (estimate: <basis>). Check: <count, by when>. Play: <name or to draft>."` with `--label lever`.

## A report

Written as in [Writing updates](writing-updates.md). An attached table shows the segments or accounts behind a decision, largest first, with the counts that rank them: at most 20 columns and 50 rows.

## A Play proposal

```text
Proposal: <what it does, for which rows>.
Play: <play name> (page: <url from deepline describe <play> --web-url>)
Rows: <which rows, from which entry>, saved as <file>.csv.
Cost: about $<amount> for <rows> (from the dry run).
Expect: <effect> (estimate; basis in task <n>).
Run it: deepline run <play name> --input '{"csv":"<file>.csv"}'
```

An ask carries text only, at most 4,000 characters. Post the rows first with `deepline outcomes post <outcome> "<which rows>" --table <file.csv>`, name that entry in the ask, and make the file in "Run it" one the person has. A run's page is `deepline runs get <run-id> --web-url`.

## The rest of the file

`deepline outcomes publish --help` lists every field. Publishing makes the outcome match the file. No `channels` leaves the outcome's channels as they are, and an empty list removes them. Bot by Deepline must be invited to each channel.
