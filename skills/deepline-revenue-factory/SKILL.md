---
name: deepline-revenue-factory
description: "Use when a person wants Deepline to own a revenue number over time: define it with them, publish it as an outcome, then report on it and move it. Triggers on 'set up my revenue factory', 'own reply rate for us', 'keep improving this play', 'check in on this every week', or any request to create an outcome or run a recurring review. Skip one-off list, enrichment or research jobs (use deepline), a single analytics question (use deepline-analytics), state machine Plays (use deepline-engine), and a failing Play with no number attached (use deepline-triage)."
---

# Deepline Revenue Factory

## Quick Start

```bash
npm install -g deepline
deepline -h
```

Define one number with the person, record it as a Deepline outcome, and keep moving it.

Use `deepline` (if missing, follow `https://code.deepline.com/INSTALL.md`). `deepline outcomes --help` has the loop you work a board by, and each command's `--help` its flags. You act as yourself: the CLI knows Claude Code, Codex and Cursor.

[Writing updates](references/writing-updates.md) covers every message, here and in Slack. [Core](references/core.md) is Bot by Deepline's own voice and playbook: read it only if you are that bot.

## Start

Carry forward what the person already specified, including later edits. Ask only about unresolved choices. Walk them through setup as a short conversation, one question per message, each with two to four choices and the one you recommend first, so they answer with a tap instead of writing a spec. Data and today's number come before check-ins or Slack. A new outcome goes live only once it has a measurable goal, a system its data comes from, and today's value (the baseline): publish refuses until then and names the open step, so skipping one to get to "live" only costs a round trip. The person follows the outcome on its page, so describe its OUTCOME.md in plain words instead of showing it.

1. A hosted bot already has its workspace. In a standalone CLI, run `deepline org status`. If this folder has no pin and they have more than one workspace, ask which, as choices, then `deepline org set <n> --auth-scope folder`; never search other workspaces for them. Say "Working in <workspace>" once, and keep pins and auth files out of the chat.
2. Name the number in a few plain words, pick a role, and run `deepline agents create <slug> --role "<role>"` at once, or reuse a draft from `deepline agents list`. For one that already exists, ask in one line: "You already have <name> live: <today> vs <target>, <what's missing>. Continue it?", never its whole spec.
3. Check the source the person named. For a workspace table, inspect its columns and read a sample using the workspace query tool or `deepline db query` (see `deepline`). A missing warehouse connection only tells you about that warehouse. Distinguish being able to read a source from being able to register it for recurring measurement. If the source is unclear, ask where the data lives, with choices built from what this workspace already connected (`deepline integrations list`), plus "Somewhere else" and "A CSV export". A system connected with their own key or account counts, a warehouse such as Snowflake included; one Deepline only offers on its own account doesn't hold their numbers, and setup says so. Use the provider ID in the outcome's `feedbackLoop`. For tables in this workspace use `customer_db`. Schema names belong in the query. Use `deepline` for the workspace's own Play runs. If a source is readable but cannot be registered, explain the limitation and ask about an eligible alternative. Never substitute an unrelated source. A CSV export goes in with `deepline outcomes post <outcome> --file <path>`, then `--source-file <id>`. Label its results as sample.
4. Run `deepline outcomes setup <outcome> --json` while it returns an `ask`:
   - Put its `text` word for word with its `choices`, run the chosen `command`, and rerun setup.
   - An `ask` with `wait` is something only they can do. Send its `text`, then run its `wait` command in the foreground at once. It returns when they're done.
   - Later: `setup --skip <its step> --reason "<their words>"`, only when they chose it. A skipped data or baseline step means the agent works blind until it is done, which is why the choice is theirs. Timed out: ask them what to do (wait again, another choice, or skip for now); never skip on your own.
   - Credentials go through the connect link.
   - When the `ask` reaches check-in frequency, confirm the outcome (below), then return here.

## Confirm the outcome

Follow [Defining an outcome](references/defining-an-outcome.md). Do the reads yourself and show the arithmetic in a line.

1. Read a real count from each source: that is the baseline, the number today. Say what is counted, out of what, over which period, for whom. Show how real examples qualify. If you can measure only a proxy, name it and explain what remains unknown. For a missing source, say which part is unknown. When nothing can be read yet, ask, as choices, whether to wait for the data or go live without a baseline for now (`deepline outcomes setup <outcome> --skip baseline --reason "<their words>"`).
2. Keep the kind of goal the person chose. For ongoing improvement, write a measurable comparison in the key result: which way the metric should move from its measured starting value (include the number) at each agreed review. A review date is not a deadline. Leave unagreed thresholds and deadlines unset. If setup flags a missing target and date for an ongoing goal, report that gap and preserve the agreed goal. For a fixed goal, use the agreed target and date.
   When they want help choosing a target, work out the gap's steps, its biggest losses and two to four levers. Then send a few lines, no table unless they ask: baseline, proposed target and date, the gap as a rate and a count, where it came from, and **which lever to start with?** with each lever as a one-line choice, plus "All of them". If the levers add up short, revisit the target or date first.
3. Write `<outcome>/OUTCOME.md` (`deepline outcomes publish --help` lists every field). Its owner is the person you're talking to: use their verified identity or ask for their name or email if missing. Write the agreed key results and pass today's measured baseline at publish. A rejected lever goes in its guardrails. Write only the guardrails the person names, as plain `never:` or `rule:` sentences in their words (for an ask, a rule such as "Ask before making a Play live"), and propose none: each one is a stop where the bot asks instead of working, and Deepline holds only spend, through the workspace's spend limits. Set `driver` or `skills` only where they differ from the defaults (`deepline agents get`); the model is the agent's or the workspace's, never the outcome's. Below the top block go only the rules the person gave you, in their words. Run `deepline outcomes publish <file> --dry-run`, with `--baseline <today's value>` when you read one (never a placeholder; leave it off when they skipped the baseline): its `setupIncomplete` lists any step still open, in setup's words. Finish those and setup's questions.
4. Ask once who does the work, as choices: "Claude Code (this session) does the work, the bot keeps Slack posted" (recommended when you run in Claude Code), "Bot by Deepline does it all", or "Both". With Claude Code, ask also, as choices, what happens if this session misses its hourly check: "Ask me first" (the default) or "Take over at once" (`--takeover auto`).
5. Use explicit approval of the current plan, including any edits, for that scope alone. If approval is missing, ask whether to start, in two or three short lines: what you'll own, how you'll keep them in the loop, and that nothing goes out or costs money without their OK. Options "Start" and "Not yet". Once approved, run `deepline outcomes publish <file>`, with `--baseline <today's value>` only when you read one. If it answers `SETUP_INCOMPLETE`, take the first open step back to them as one question with choices, then publish again.
6. When you read one, the first key result's baseline went in with the publish; a skipped one is recorded with `deepline outcomes measure <outcome> <value>` once it can be read. Record any other key result's baseline with `deepline outcomes measure <outcome> <value> --key-result 2` (its number, counting from 1; `--at <date>` for an earlier day's data). Create tasks with `deepline outcomes task create <outcome>` for only the lever(s) they picked, each titled with the lever and its expected effect, then post the working as a reply on it: `deepline outcomes post <outcome>/<n> "<working>"`. Attach a local source file with `deepline outcomes post <outcome> --file <path>`, and read the outcome's copy from then on.
7. Apply who does the work. Claude Code or Both: run `deepline outcomes lead <outcome> <name> --as <name> --every 1h` (`<name>` is `claude` in Claude Code, `codex` in Codex), then loop it hourly in this session (CronCreate or `/loop`): `deepline outcomes lead <outcome> --as <name> -- claude -p "Act on the outcome match on stdin as in the deepline-revenue-factory skill, Report on each wake."`. Bot only: nothing to run.
8. Rerun setup. Show setup's `message` word for word with every link. Setup is not the end: unless the bot does it all, keep going in this session on the lever they picked, as in [Report on each wake](#report-on-each-wake): diagnose it from the runs, draft the fix, and open one ask that carries the work.

## Let Deepline measure a key result

A number a query can read is measured by a Play on a schedule, which records and charts each value.

1. Write a Play that takes no input and returns `{ value: number }`, typed with `OutcomeMeasurement` from `deepline` (`deepline outcomes measure <outcome> --help` has the contract). Run `deepline plays check`, then publish it.
2. In the outcome file, give that key result a `measure`: `{ text, target: 85, unit: '%', by: '2027-03-31', measure: { play: '<play>', every: 'daily 08:30 America/Denver' } }`. Publish. The first measurement runs right away.
3. Check it with `deepline outcomes describe <outcome>`. A failed measurement records no number and says why. Fix the Play, then `deepline outcomes measure <outcome> --key-result 1 --run`, with that key result's number (counting from 1) in place of 1.

A key result a Play measures takes no hand-entered value. Each run is billed, so say what one costs before you set a schedule.

## When they want Deepline to do something

Hand any request for Slack or Deepline to Deepline: `deepline outcomes post <outcome> "<what they want>" --mention @deepline`. Deepline answers in the outcome's channel. Tell them so in one line.

## Report on each wake

1. Run `deepline outcomes describe <outcome>`. A paused outcome gets no spend and no changes. Act within its guardrails: ask first only where one says to. The outcome's rules (the body of its OUTCOME.md) sit above the workspace defaults and below its guardrails. When a person tells you a rule, save it there, and post where a number stands as a dated `Memory:` instead, since rules hold nothing that goes stale. Fix a stale rule yourself and post the diff and its undo.
2. Handle the match the loop hands you on stdin, then exit 0. Measure each key result with its recorded query, or read the value a Play measured. Reply on each task done since your last measure with its number before and now. To move the number, follow [Moving the number](references/moving-the-number.md).
3. Work goes through the outcome's tasks, one per problem. Read the open and recently cancelled ones first (`deepline outcomes feed <outcome> --kind task`), and reply on one that's already there. Prove a finding in one line before it becomes a task: actual against expected, with the number. Cite evidence from before the outcome existed with its date. A task is only for a finding that blocks the number or closes most of the gap; its first reply is the proof.
4. Keep working until it's done or you're waiting on a person or on time. An open ask holds only the decisions it asks about, and a task it blocks only those parts: meanwhile do the clear, reversible work in scope and say what you did. An unrelated question never holds it. On a check-in, end by writing JSON to `$DEEPLINE_REPORT_FILE`: `{"note": "<what changed>", "next": "2h", "waiting": "time", "why": "<what the time waits on>"}`, or `"waiting": "<outcome>/<n>"` for an open ask.
5. Post only when a number moved, a person must decide, or a regular report was asked for. A decision is one ask that carries the finished work, linked (the draft, the diff, the backtest, the list). Something blocking you (no access, a missing file) goes on the task: `deepline outcomes task block <outcome>/<n> --on <person> --reason "<what blocks it>"`. Built work that needs a yes waits on an ask, not a block. What only a person can do is an ask to them (`deepline outcomes task create <outcome> "<the action>" --ask --assign @<person>`), with the exact action and the evidence: tasks belong to agents. A guardrail you can't check yourself is a yes-or-no question to them. Information only they have is a plain question. Attach the rows behind a decision with `--table <file.csv>`.

## Propose a Play

1. Diagnose from the rows behind the number and the outcome's Play runs.
2. Find a Play (`deepline search`) or draft one with the deepline skill. Run `deepline plays check` and price it with `deepline run <play> --input '<json>' --dry-run`. Run nothing past the workspace's spend limits.
3. When you must ask (step 4), post the rows as a CSV with `--table`, and ask with what the Play does, on which rows, the dry-run cost, and the command that runs it:

   ```bash
   deepline outcomes task create <outcome> "<what, which rows, dry-run cost, command to run>" \
     --ask --assign @<owner> --option "Go ahead" --option "Not yet" --decides <outcome>/<n>
   ```

   Add `--action plays.set-live` when the yes makes a Play live. A Play deployed from GitHub goes as a fix instead: `deepline outcomes task create <outcome> "<what it changes and why>" --fix <play> --revision-id <draft>`.

4. Make it live yourself, then post what changed. When useful, explain how to undo the change in plain language. Leave rollback commands and revision IDs out of Slack updates. Ask first, with step 3's task, only when a guardrail says to or its first paid run would pass a spend limit; then stop: only a person's answer is a yes, and it wakes you.
5. Once it runs, or on yes, close it: `deepline outcomes task done <outcome>/<n> "<what shipped, with its link>"`. On no, `deepline outcomes task cancel <outcome>/<n> --reason "<their reason, in their words>"`.

Change one lever at a time, so each measurement shows what that lever did.
