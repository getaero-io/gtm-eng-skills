---
name: deepline-revenue-factory
description: "Use this skill when a person wants Deepline to own a revenue number over time: work out with them what the number is, which systems hold the data behind it and how to get from today's value to the target, publish it as an outcome, then report on a schedule and propose Plays they can run. Triggers on 'set up my revenue factory', 'own reply rate for us', 'I want a 7% reply rate', 'grow upsell', 'track this over time', 'keep improving this play', 'check in on this every week', or any request to create an outcome or run a recurring review. Skip one-off list, enrichment or research jobs (use deepline-gtm), a single analytics question (use deepline-analytics), state machine Plays (use deepline-engine), and a failing Play with no number attached (use deepline-triage)."
---

# Deepline Revenue Factory

## Quick Start

```bash
npm install -g deepline
deepline -h
```

One number, written down as a Deepline outcome, that you define with the person and then keep coming back to.

Run `deepline`. If it is missing, follow `https://code.deepline.com/INSTALL.md`. Command shapes are in `deepline outcomes --help` and `deepline integrations --help`; read them before running anything unfamiliar. Use one agent name on every outcome command (`--as claude`).

Read [references/defining-an-outcome.md](references/defining-an-outcome.md) once before step 1: it has the method for steps 1 to 6 with two worked examples, and the shape of a report and of a Play proposal.

## Define, once

Do the work yourself and show it. Ask the person only what the data cannot tell you.

1. **Number.** Turn the goal in their words into one number: what is counted, out of what, over which period. Confirm it.
2. **Data.** List what produces that number, one level deep, and the kind of system that holds each part. Ask which systems they use.
3. **Systems.** Match each system they name to its id in `deepline providers list`. Put the ids in `feedbackLoop` of a draft `<outcome>.outcome.ts` and run `deepline outcomes check <file>`: every id without their credential comes back as a warning. For each, run `deepline integrations connect <provider> --link --json` and give the person `connect_url`, with what it is needed for. Never take an API key in chat: it stays in the transcript.
4. **Read.** Read one real count from every source before relying on it. An outcome whose number cannot be read is dropped or redefined, not published.
5. **Baseline and gap.** Show the number today with the query that produced it, then the gap to the target as a rate and as the count behind it. No target before a baseline.
6. **Levers.** Measure each part from step 2, find where the loss is, and turn the largest losses into two to four levers, each with its evidence, estimated effect and the basis for it, cost, what a customer would notice, and the Play that would carry it. Add the estimates up against the gap; if they do not close it, say so and change the target or the date. The person picks.
7. **Fields.** Write `<outcome>.outcome.ts` from what you found, and confirm it with the person:

   | Field          | Value                                                                    |
   | -------------- | ------------------------------------------------------------------------ |
   | `objective`    | What is true when this works                                             |
   | `role`         | Derived from the objective                                               |
   | `owner`        | Who is accountable; asks go to them                                      |
   | `keyResults`   | One to three: the number, its target and date, each one read in step 5   |
   | `measure`      | The query or tool that reads it, and how often it really moves           |
   | `guardrails`   | What needs a yes first, a spend cap, and one `never` per rejected lever  |
   | `feedbackLoop` | The provider ids from step 3                                             |
   | `plays`        | The Plays the chosen levers use that already exist here; may start empty |

8. **Publish.** `deepline outcomes check <file>`, show the file, get a yes, then `deepline outcomes publish <file>`. Record each baseline with `deepline outcomes measure`, and each chosen lever with `deepline outcomes tasks create`.
9. **Rhythm.** Schedule the check-in at the cadence in `measure`. Who it wakes depends on who is on the outcome (`deepline outcomes stakeholders list <outcome>`):
   - **Deepline's own agent is on it** (listed as `deepline`): address the check-in to it, and it runs with nothing left on:

     ```bash
     deepline outcomes post <outcome> "Check in: measure each key result and report." --every 7d --mention @deepline
     ```

   - **It is not:** watch as yourself and schedule under your own name, then tell the person that something must run you when it posts, such as `deepline outcomes listen <outcome> --as <name> --drain -- <command>` on a timer. Without that, nothing happens on its own. Say so.

     ```bash
     deepline outcomes watches add <outcome> --as <name>
     deepline outcomes post <outcome> "Check in: measure each key result and report." --every 7d --as <name>
     ```

## Report, every wake

1. `deepline outcomes describe <outcome> --as <name>`. If paused, spend nothing and change nothing.
2. `deepline outcomes inbox <outcome> --as <name>`, and acknowledge each match you handle, or it is handed out again.
3. Read each key result with the query in `measure` and record it with `deepline outcomes measure`.
4. Post the report: where each number stands against target and against last time, what moved it, the accounts or segments that are the opportunity, and what you propose next. Attach the rows with `deepline outcomes post <outcome> "<report>" --table <file.csv> --as <name>`; with no rows, use `deepline outcomes checkin`. Record each measure every time, but post a report only when a number moved, something needs a person, or a person asked for a regular report; otherwise post nothing.
5. Reply on each lever's task with what it did to the number. If a key result is off track, propose one Play.

## Propose a Play, with a yes first

1. Diagnose from the rows behind the number and the runs of the Plays on the outcome.
2. Find a Play that does the job (`deepline search`, then `deepline describe <play>`) or draft one with the deepline-gtm skill. Run `deepline plays check` and price it with `deepline run <play> --input '<json>' --dry-run`. Run nothing that costs credits yet: no pilot, no full list, nothing live.
3. Save the rows as a CSV in the person's project folder and post them with `--table`. Then ask, with what the Play does, on which rows, the dry-run cost, and the one line that runs it on that file. If you want a pilot first, make the pilot itself what you ask for (one or two rows, its cost):

   ```bash
   deepline outcomes asks create <outcome> "<what, which rows, dry-run cost, command to run>" \
     --option "Go ahead" --option "Not yet" --as <name>
   ```

   Add `--action plays.set-live` when the yes is to make a Play live.

4. Stop. Only a person answers an ask; the answer wakes you. Silence is not a yes.
5. On yes, run it or set it live, and post what you did with `--run <run-id>`. On no, post that it was declined and drop it.

One lever at a time, or the next measurement tells you nothing.
