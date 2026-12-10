---
name: deepline-revenue-factory
description: "Use when a person wants Deepline to own a revenue number over time: define the number with them, find the systems that hold its data and the path from today's value to the target, publish it as an outcome, then report on a schedule and propose Plays they can run. Triggers on 'set up my revenue factory', 'own reply rate for us', 'I want a 7% reply rate', 'grow upsell', 'track this over time', 'keep improving this play', 'check in on this every week', or any request to create an outcome or run a recurring review. Skip one-off list, enrichment or research jobs (use deepline-gtm), a single analytics question (use deepline-analytics), state machine Plays (use deepline-engine), and a failing Play with no number attached (use deepline-triage)."
---

# Deepline Revenue Factory

## Quick Start

```bash
npm install -g deepline
deepline -h
```

Define one number with the person, record it as a Deepline outcome, and keep coming back to it.

Use `deepline` (if missing, follow `https://code.deepline.com/INSTALL.md`), one agent name for yourself wherever a command takes `--as`, and `--help` for unfamiliar commands.

## How you write

[Core](references/core.md) is how any agent runs an outcome, in under 375 words: read it first. Write every message, to the person here and to people in Slack, as in [Writing updates](references/writing-updates.md).

## Start

Data and today's number come before check-ins or Slack. Ask one question at a time, as choices (your ask-question tool if you have one), writing nothing between questions. The person follows the outcome on its page: describe its OUTCOME.md in plain words, never show it.

1. Run `deepline org status`. If this folder has no pin and they have more than one workspace (`deepline org set` lists them), ask which, as choices, then `deepline org set <n> --auth-scope folder`; never search other workspaces for them. Say "Working in <workspace>" once; never show pins, auth files or scopes.
2. Name the number in a few plain words, no date; pick a role; run `deepline outcomes setup "<name>" --role "<role>"` at once (or reuse a draft from `deepline outcomes list`). Commands take that name in quotes. For one that already exists, ask in one line: "You already have <name> live: <today> vs <target>, <what's missing>. Continue it?", never its whole spec.
3. Ask where its data lives. Add each system with `deepline outcomes setup <outcome> --system <provider>` (ids from `deepline providers list`; `deepline` is this workspace's Play runs, for a number such as Play reliability). A CSV export instead: `deepline outcomes post <outcome> --file <path>`, then `--source-file <id>`; label its results as sample.
4. Run `deepline outcomes setup <outcome> --json` while it returns an `ask`:
   - Put its `text` word for word with its `choices`; run the chosen `command` (adjust `--at` for their own answer); rerun setup.
   - An `ask` with `wait` only they can do: send its `text`, then run its `wait` command in the foreground at once. It opens the page and returns when they're done: carry on without asking them to tell you.
   - Later: `setup --skip <its step>` (`--reason "<their reason>"` if given). Timed out: ask them what to do (wait again, another choice, or skip for now); never skip on your own.
   - Credentials go through the connect link, never in chat.
   - When the `ask` moves past the connection to check-in frequency, confirm the outcome (below), then return here.

## Confirm the outcome

Follow [Defining an outcome](references/defining-an-outcome.md); do the reads yourself and show the arithmetic in a line.

1. Read a real count from each source; define what is counted, out of what, over which period, for whom. Call sample data "sample data", never in capitals. For a missing source, say which part is unknown.
2. Work out the gap's steps, biggest losses and two to four levers (evidence, effect, cost, what a customer would notice). Then send a few lines, no table unless they ask: baseline, proposed target and date, the gap as a rate and a count, the query or export it came from, and **which lever to start with?** with each lever as a one-line choice (plus "All of them"). If the estimates add up short, revisit the target or date first.
3. Write `<outcome>/OUTCOME.md` (`deepline outcomes publish --help` shows every field). Its top block, between two lines of `---`, holds `name` (the outcome id), the agreed objective, role, owner (the person you're talking to: ask for their name or email if you don't know it, never guess), key results (target and date only: today's number goes in the baseline measurement, where it can't go stale), measure, guardrails (a rejected lever goes here), the agreed provider ids in `feedbackLoop`, existing Plays for the chosen levers, the Slack `channels` with one `mainChannel`, the `people` on it, and only for what differs from Bot by Deepline's workspace defaults (`deepline agents get`): `driver`, `model`, `skills`, `wakeOn` or `maxTurnsPerHour`. Below the top block go the outcome's rules, in the person's words: write only rules they gave you, or leave it empty. Ask once, as choices, how far Deepline goes on its own, and write their pick as `autonomy`: "Act within the guardrails" (`ship`, the default: Deepline acts within the guardrails; set autonomy to draft or propose to approve each change first.), "Draft, then ask" (`draft`), "Propose only" (`propose`: tasks with evidence, nothing built until they ask). Never raise it yourself later. Run `deepline outcomes publish <file> --dry-run`, then finish setup's questions (Start, step 4). Once you have its data, today's number, the levers and who's around: Ask once who does the work, as choices: "Claude Code (this session) does the work, the bot keeps Slack posted" (recommended when you run in Claude Code), "Bot by Deepline does it all", or "Both". With Claude Code, say the rail in one line and ask it as choices: if this session misses its hourly check, Deepline pings it and asks them whether Bot by Deepline takes over ("Ask me first", the default) or the bot takes over at once ("Take over at once", `--takeover auto`). Then ask whether to start in two or three short lines, no link, not every guardrail: what you'll own (today's number to the target by the date), how you'll keep them in the loop, and that nothing goes out or costs money without their OK; options "Start" and "Not yet". On "Start", run `deepline outcomes publish <file>`.
4. Record each baseline with `deepline outcomes measure` (`--at <date>` when the data is from an earlier day, such as an export's date) and only the lever(s) they picked with `deepline outcomes task create`, titled in one glanceable line (lever and expected effect), then post the working as a reply on it: `deepline outcomes post <outcome>/<n> "<working>"`. Attach a local source file not yet on the outcome with `deepline outcomes post <outcome> --file <path> "<what it is>"` and read the outcome's copy from then on.
5. Apply who does the work. Claude Code or Both: run `deepline outcomes lead <outcome> <name> --as <name> --every 1h` (add `--takeover auto` on "Take over at once"), then schedule its loop hourly in this session (CronCreate or `/loop`): `deepline outcomes lead <outcome> --as <name> -- claude -p "Act on the outcome match on stdin as in the deepline-revenue-factory skill, Report on each wake."`; Bot by Deepline keeps Slack posted and takes over if the session stops. Messages in the outcome's channel that mention @<name> reach the loop; its replies go back to their Slack thread. Bot only: nothing to run. Either way, the owner is asked for decisions, never handed work: what only a person can do is a task for them with the exact action and the evidence (`outcomes task <outcome> "<exact action>" --assign <person>`).
6. Rerun setup. For a session or routine, follow the check-in rhythm's scheduling instructions and reuse its wake on retries (the outcome creates one check-in task per cadence). Show setup's `message` word for word with every link, no summary of your own; name the main channel once the greeting is confirmed. Setup is not the end: unless the bot does it all, keep going in this session on the lever they picked, as in [Report on each wake](#report-on-each-wake) and "Queue it up": diagnose it from the runs, draft the fix, and open one ask that carries the work.

## Let Deepline measure a key result

A key result whose number a query can read should be measured by a Play, not by hand: Deepline runs it on a schedule, records each value with its run, and charts it with the target.

1. Write a Play that takes no input and returns `{ value: number }`, typed with `OutcomeMeasurement` from `deepline`. Optional: `series` (earlier `{ at, value }` points, so the first run draws a history), `breakdown` (`{ label, value }` rows), `evidence` (`{ label, url }` links), `note`. Examples: a warehouse count through `ctx.tools.execute`; Play reliability as completed runs out of the last 100. `deepline outcomes measure --help` has the contract; `deepline plays check`, then publish it.
2. In the outcome file, write that key result as an object: `{ text, target: 85, unit: '%', by: '2027-03-31', measure: { play: '<play>', every: 'daily 08:30 America/Denver' } }`. Publish; the first measurement runs right away.
3. Check it with `deepline outcomes describe <outcome>`: the value, its change, a sparkline and when it was measured. A wrong return shows "measurement failed: <why>" and records no number; fix the Play, then measure again, for example key result 2: `deepline outcomes measure <outcome> --key-result 2 --run`.

Never `deepline outcomes measure <value>` a key result a Play measures. Each run is an ordinary, billed run: say what one costs before you set a schedule.

## When they want Deepline to do something

Hand any request for Slack or Deepline to Deepline: `deepline outcomes post <outcome> "<what they want>" --mention @deepline` (`deepline outcomes describe <outcome> --json` lists each person's @name under stakeholders). Deepline answers in the outcome's Slack channel; tell them so in one line and don't write the report yourself.

## Report on each wake

1. Run `deepline outcomes describe <outcome> --as <name>`. For a paused outcome, spend nothing and change nothing. Go only as far as its `Autonomy` line says. Follow the outcome's rules (the body of its OUTCOME.md; `deepline outcomes describe <outcome> --source` prints it), above the workspace defaults and below its guardrails: a change to them nobody asked for is a task for its owner (`deepline outcomes task create <outcome> "<the change>" --ask --assign @<owner>`); when a person tells you a rule, save it there yourself.
2. Handle the match the driver loop hands you on stdin (a check-in, a mention, a reply, a task for you); exit 0 when it is handled. Measure each key result with its recorded query, except one a Play measures (read its value from describe). Then reply on each task done since your last measure with its before and after: `deepline outcomes post <outcome>/<n> "<number before it shipped> → <now>"`.
   To move a number, follow [Moving the number](references/moving-the-number.md): which lever, when, and what to ask first.
3. Work goes through the outcome's tasks, one per problem you act on. First read the open and recently cancelled ones (`deepline outcomes feed <outcome> --kind task`): work already there gets a reply, never a second task, and a cancelled one comes back only when its evidence changed (say what changed). Prove a finding before it becomes a task, in one line: actual against expected, with the number, ending real, already fixed, false or needs a run. Only a real finding that blocks the number or closes most of the gap becomes a task; the rest stay in your notes. A new one is `deepline outcomes task create <outcome> "<problem>: <expected effect>" --as <name>`, with that proof (counts, a run link) as its first reply.
4. Keep working toward the outcome until it's done or you're waiting: on a person (an open ask) or on time. On a check-in, end by writing what it came to as JSON to `$DEEPLINE_REPORT_FILE`: `{"note": "<what changed>", "next": "2h", "waiting": "time", "why": "<what the time waits on>"}`, or `"waiting": "<outcome>/<n>"` for an open ask. Never end a wake on neither: Deepline then checks back on its own.
5. Post only when a number moved, a person must decide, or a regular report was requested: one standalone message, written as in [Writing updates](references/writing-updates.md). Mark a number you inferred as unconfirmed; leave sources and how it was counted to the outcome. Queue it up for the person: do all the work you can first (the draft, the diff, the backtest, the list), so a decision needed is one click: its ask carries that finished work, linked, with buttons that name the action; an agent's ask with nothing linked is refused (`ASK_NEEDS_WORK`). Nothing to build because something blocks you (no access, a missing file)? `deepline outcomes task block <outcome>/<n> --on <person> --reason "<what blocks it>" --as <name>`; a reply from them moves it on. Built work never waits on a block: it waits on an open ask to that person carrying it. A guardrail you can't check yourself is a question to the person, never a request for a document: "Have any of these 30 asked to be deleted?" with "Yes, hold them" and "No, recover all". Never ask whether to look into something; look. The brief's Declined lists what people turned down, with why: never propose those again unless the evidence changed. A change made links its task, Play or run. Attach the rows behind a decision with `deepline outcomes post <outcome> "<report>" --table <file.csv> --as <name>`; otherwise no table.

## Propose a Play, with a yes first

1. Diagnose from the rows behind the number and the outcome's Play runs; the problem is a task (Report on each wake, step 3).
2. Find a Play (`deepline search`, `deepline describe <play>`) or draft one with the deepline-gtm skill. Run `deepline plays check`; price it with `deepline run <play> --input '<json>' --dry-run`. Run nothing that costs credits: no pilot, no full list, nothing live.
3. Save the rows as a CSV in the person's project folder and post them with `--table`. Ask with what the Play does, on which rows, the dry-run cost, and the one line that runs it on that file. For a pilot, ask for the pilot itself (one or two rows, its cost):

   ```bash
   deepline outcomes task create <outcome> "<what, which rows, dry-run cost, command to run>" \
     --ask --assign @<owner> --option "Go ahead" --option "Not yet" --decides <outcome>/<n> --as <name>
   ```

   `--decides` names the task the ask decides; it waits on the ask. Add `--action plays.set-live` when the yes makes a Play live. A Play deployed from a GitHub repository is never set live: send the draft as a fix instead, `deepline outcomes task create <outcome> "<what it changes and why>" --fix <play> --revision-id <draft> --as <name>`. It becomes a task carrying the diff (`deepline outcomes task diff <outcome>/<n> | git apply`), and a pull request where the GitHub app may write, whose merge closes it.

4. Stop. Only a person answers an ask; the answer wakes you. Silence is not a yes. A spend cap in `guardrails` is a ceiling, not a yes: each lever's first paid run, a pilot of any size included, needs its own answered ask. Never plan or announce a paid run before that answer.
5. On yes, run it or set it live, then `deepline outcomes task done <outcome>/<n> "<what shipped, with the run or Play link>" --as <name>`. On no, `deepline outcomes task cancel <outcome>/<n> --reason "<their reason, in their words>" --as <name>`: it is not proposed again unless the evidence changes.

Change one lever at a time, so each measurement shows what that lever did.
