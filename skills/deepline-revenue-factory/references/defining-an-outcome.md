# Defining an outcome

The method behind steps 1 to 6 of the skill, then the shape of a report and of a Play proposal. Tool, Play and provider names change: find the current ones with the command in each row, never from memory.

## 1. Number

Write the goal as `counted ÷ out of`, for a population, over a period. Confirm it before reading anything.

| Said              | Number                                                                              |
| ----------------- | ----------------------------------------------------------------------------------- |
| "a 7% reply rate" | Human replies ÷ delivered first emails, outbound to ICP accounts, last 4 weeks      |
| "grow upsell"     | Expansion revenue closed per quarter from accounts that were customers at its start |

## 2. Data

Break the number into the steps that produce it, one level deep, so that multiplying or adding the steps gives the number back. Each step must be a count you can read.

- Reply rate: sent to the right people → delivered → opened → replied.
- Upsell: customers → with headroom (usage or seats near the plan limit) → with a reachable buyer → offered → accepted, times the size of the step up.

For each step ask: what is counted, where is it first recorded, which field splits it into segments, and what changes before the number does?

## 3. Systems

| Data                                          | Kind of system        | Find the tools                                                   | Read it                                                                                                       |
| --------------------------------------------- | --------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Accounts, contacts, deals, plan, renewal date | CRM                   | `deepline tools list crm`                                        | Synced CRMs: `deepline integrations sync status`, then `deepline db query`. Others: the provider's list tools |
| Sends, deliveries, opens, replies, sequences  | Sequencer             | `deepline tools list outbound_tools`                             | The provider's campaign analytics tools                                                                       |
| Product usage, seats, invoices, revenue       | Warehouse or database | `deepline tools list data_warehouse`                             | The deepline-analytics skill                                                                                  |
| Calls and meetings                            | Call recorder         | `deepline tools list meeting_intelligence`                       | The provider's list tools                                                                                     |
| Tickets and conversations                     | Support or chat       | `deepline tools list messaging`                                  | The provider's list tools                                                                                     |
| Anything Deepline has no integration for      | Export                | `deepline search "<what to read>"` returns nothing that reads it | Ask for a warehouse table that carries it, or a CSV                                                           |

Billing, product analytics and support data usually reach Deepline through the warehouse, not a direct integration: ask where usage and invoices land.

Check every system at once: a draft file needs only `role`, `owner`, `objective`, `keyResults` and `feedbackLoop`, and `deepline outcomes check <file>` warns on each `feedbackLoop` id that has no credential of theirs. List only the person's own systems there. In `deepline search "<what to read>" --type tools --json`, `credentialStatus` says the same per tool: `connected` is their account, `managed` is Deepline's key and holds none of their data. Send every connect link in one message.

## 4. Read

A source counts when one query returns a real row count for the step it feeds. Run `deepline describe <tool>` before `deepline run <tool> --input '<json>'`; reads on the person's own connection cost no credits. For SQL, list the tables first (`deepline db query --sql "select table_schema, table_name from information_schema.tables"`): a table that exists with zero rows is not readable yet. A step with no readable source is either dropped from the tree (say what is then unknown) or waits for its connection.

## 5. Baseline and gap

State the number, the period, the two counts and the query. Then the gap, both ways:

> 4.1% today (197 replies ÷ 4,820 delivered, last 4 weeks). Target 7%. Gap 2.9 points: about 140 more replies on the same volume.

Under about 30 events in the numerator, say the number is too noisy to steer by and lengthen the period.

A key result is this line with its date: `Reply rate of 7% on outbound to ICP accounts by March 31 (4.1% on Dec 1)`. The query goes in `measure`. A number whose source is not connected yet is a task, not a key result.

## 6. Levers

1. Measure every step from section 2, overall and by the segments the data has (sequence, persona, plan, account size, owner). Count each step inside the chain and on its own: work done outside the chain (offers to accounts with no headroom) is a loss too.
2. Rank the losses: the step or segment that sits furthest below the rest, weighted by its volume.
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

4. An estimate's basis is one of: a better segment in the same data ("sequence B already gets 6.8%"), a past change in the same account, or a stated assumption. Name which. With no basis, say the data is too thin and propose a small test instead of a number.
5. Add the estimates and compare with the gap. If they fall short, say by how much, and offer a lower target, a later date or a lever outside the data. "Not reachable from these levers" is a valid result.
6. Record each chosen lever as a task, and reply on that task with the result at each check-in. A rejected lever becomes a `never` guardrail.

   ```bash
   deepline outcomes tasks create <outcome> "Lever: <change>. Expect: <effect> (estimate: <basis>). Check: <count, by when>. Play: <name or to draft>." --label lever --as <name>
   ```

## Worked: reply rate to 7%

- Number: replies ÷ delivered, ICP sequences, 4 weeks. Baseline 4.1% (197 ÷ 4,820). Gap: 140 replies.
- Steps: 5,300 sent → 4,820 delivered (91%) → 2,070 opened (43%) → 197 replied (9.5% of opens).
- Loss: delivery is 91% against 97% on the two newest mailboxes; sequence C has 38% of volume and a 2.2% reply rate against 6.8% on B.
- Levers: verify emails before sending (estimate +320 delivered, about +13 replies; basis: the newer mailboxes). Move C's persona onto B's first email (estimate +84 replies if C reaches B's rate, +42 at half; basis: B, a different persona, so take the low end).
- Arithmetic: 55 to 97 of 140. Short. Say so: 6% by the date is supported, 7% needs a third lever or more time.

## Worked: upsell

- Number: expansion revenue closed this quarter from existing customers. Baseline 42k USD from 6 accounts. Target 90k USD. Gap 48k USD: about 7 more expansions at the 7k USD average.
- Steps: 212 customers → 41 at 85% or more of their seat limit → 23 of those with a known buyer contact → 9 offered → 6 accepted.
- Loss: 14 accounts with headroom and a buyer were never offered; 18 with headroom have no buyer on file.
- Levers: a weekly list of accounts over the limit with a buyer, to the account owner (estimate +9 at the 67% acceptance seen so far, on a sample of 9: label it thin). Find the buyer at the 18 (estimate +3 to +6; basis: the same rates, after a contact-finding Play at its listed cost).
- Arithmetic: 12 to 15 against 7 needed, on thin data. Proceed, and check offers made after the first cycle.

## A report

```text
Reply rate 4.6% (target 7% by Mar 31; 4.1% last week). 221 ÷ 4,790 delivered.
Moved: delivery 91% → 95% after email verification went live (task 12).
Opportunity: sequence C, 1,810 delivered at 2.3%. Table attached: 5 segments by gap.
Next: asking to move C's persona to B's first email (ask 19). Nothing else changed.
```

Headline first, one screen at most. The table is the segments or accounts behind "Opportunity", largest first, with the counts that rank them: at most 20 columns and 50 rows.

## A Play proposal

```text
Proposal: find the buyer at 18 customers over their seat limit with no contact on file.
Play: <play name> (page: <url from deepline describe <play> --web-url>)
Rows: the 18 accounts in <outcome>/21, saved as accounts.csv.
Cost: about 13 credits for 18 (from the dry run).
Expect: 3 to 6 more expansions this quarter (estimate; basis in task 14).
Run it: deepline run <play name> --input '{"csv":"accounts.csv"}'
```

An ask carries text only, at most 4,000 characters. Post the rows first with `deepline outcomes post <outcome> "<which rows>" --table <file.csv>`, name that entry in the ask, and make the file in "Run it" one the person has. A run's page is `deepline runs get <run-id> --web-url`.
