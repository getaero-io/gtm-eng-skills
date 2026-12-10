# Defining an outcome

The method for refining a draft once its sources are connected, and the shapes of a report and a Play proposal. Tool, Play and provider names change: find current ones with the commands below, never from memory.

## 1. Number

Write the number as `counted ÷ out of`, for a population, over a period (a vague "grow X" becomes, say, expansion revenue closed per quarter from accounts that were customers at its start). Check the definition against the data before asking the person to confirm a target.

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

Start setup as soon as the person names the systems: add each provider id with `deepline outcomes setup <outcome> --system <provider> --json`, use its connection links, then its Slack step (`deepline integrations slack install` connects Slack). Keep the provider ids for the file's `feedbackLoop`. Only systems on the person's own account or key belong there, or `deepline` for this workspace's Play runs (a number like Play reliability); a data provider Deepline runs on its own account is refused. A CSV has no provider id: record its source and export date so the baseline can be repeated.

## 4. Read

A source counts when one query returns a real row count for its step. Run `deepline describe <tool>` before `deepline run <tool> --input '<json>'`; reads on the person's own connection cost no credits. For SQL, list the tables first (`deepline db query --sql "select table_schema, table_name from information_schema.tables"`): a table with zero rows is not readable yet. A step with no readable source is dropped from the tree (say what is then unknown) or waits for its connection.

## 5. Baseline and gap

State the number, the period, both counts and the query, then the gap both as a rate and as a count:

> 4.1% today (197 ÷ 4,820, last 4 weeks). Target 7%. Gap 2.9 points: about 140 more on the same volume.

Under about 30 events in the numerator, say the number is too noisy to steer by and lengthen the period.

A key result is that line with its date: `<target> of <population> by <date>`. Today's number is not part of it (it goes stale): record it as the first measurement with `deepline outcomes measure`. The query goes in `measure`. A number whose source is not connected yet is a task, not a key result.

## 6. Levers

1. Measure every step, overall and by each segment the data has. Count each step inside the chain and on its own: work done outside the chain is a loss too.
2. Rank the losses: the step or segment furthest below the rest, weighted by volume.
3. For each of the top two to four, write a lever:

   | Part     | Content                                                                                                       |
   | -------- | ------------------------------------------------------------------------------------------------------------- |
   | Evidence | The counts that show the loss, and the query                                                                  |
   | Change   | What would be done differently, and to which rows                                                             |
   | Effect   | Estimated movement in the key result, labelled as an estimate, with the arithmetic and its basis              |
   | Cost     | Credits (`deepline plays cost <play>`, or `deepline run <play> --input '<json>' --dry-run`) and people's time |
   | Noticed  | What a customer or prospect would see                                                                         |
   | Check    | The count that shows within one check-in whether it worked                                                    |
   | Play     | The Play that carries it: one found with `deepline search`, or "to draft"                                     |

4. An estimate's basis is a better segment in the same data, a past change in the same account, or a stated assumption: name which. Label an estimate from a small sample as thin, and take the low end when the basis differs from the rows the lever changes. With no basis, say the data is too thin and propose a small test instead of a number.
5. Add the estimates and compare with the gap. If short, say by how much and offer a lower target, a later date or a lever outside the data. "Not reachable from these levers" is a valid result. Thin data that clears the gap: proceed, and check after the first cycle.
6. Ask the person which lever to start with, each as a one-line choice; the table above is your working, not the message. Record each chosen lever as a task and reply on it with the result at each check-in. A rejected lever becomes a `never` guardrail.

   ```bash
   deepline outcomes task create <outcome> "Lever: <change>. Expect: <effect> (estimate: <basis>). Check: <count, by when>. Play: <name or to draft>." --label lever --as <name>
   ```

## A report

Headline first, one screen at most, in the order the skill gives:

```text
<Number> is <value> against <target> by <date>, <change> since <last time>. <Source> counted <numerator> of <denominator> over <period>.
<What could not be confirmed, and how it may skew the number.>
Decision needed: <question>? [Review and choose](<ask URL>)
<What changed and its effect.> [<Task>](<task URL>)
```

An attached table shows the segments or accounts behind a decision, largest first, with the counts that rank them: at most 20 columns and 50 rows.

## A Play proposal

```text
Proposal: <what it does, for which rows>.
Play: <play name> (page: <url from deepline describe <play> --web-url>)
Rows: <which rows, from which entry>, saved as <file>.csv.
Cost: about <credits> for <rows> (from the dry run).
Expect: <effect> (estimate; basis in task <n>).
Run it: deepline run <play name> --input '{"csv":"<file>.csv"}'
```

An ask carries text only, at most 4,000 characters. Post the rows first with `deepline outcomes post <outcome> "<which rows>" --table <file.csv>`, name that entry in the ask, and make the file in "Run it" one the person has. A run's page is `deepline runs get <run-id> --web-url`.

## The rest of the file

Beyond the number, the file says who sees and works the outcome. All optional; publishing makes the outcome match the file.

- `channels` and `mainChannel`: the Slack channels that show the outcome, as `#name`, and the one synced with the feed, where check-ins post. Bot by Deepline must be invited to each. No `channels` leaves the outcome's channels as they are; an empty list removes them.
- `people`: the people on it besides the owner, as `@handle` or email.
- `agent`: this outcome's overrides of Bot by Deepline's workspace settings (`deepline agents update`): `model`, `checkin`, `wakeOn`, `maxTurnsPerHour`, and `skills` and `instructions`, which add to the workspace's. Leave out whatever should stay the default.
