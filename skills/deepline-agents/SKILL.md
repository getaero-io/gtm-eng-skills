---
name: deepline-agents
description: "Set up a Deepline agent with a person by asking short questions, or pick one back up. An agent owns a number or an area of work over time: it checks in, does the work and reports. Triggers on '/deepline-agents', 'set up an agent', 'new agent', 'I want an agent that books more meetings', 'what are my agents doing', or 'continue my agent'. Skip one-off list, enrichment or research jobs (use deepline), a single analytics question (use deepline-analytics), and a failing Play with no agent attached (use deepline-triage)."
---

# Deepline Agents

## Quick Start

```bash
npm install -g deepline
deepline -h
```

Help the person sort out what they want an agent to own, then set it up with them. They answer short questions; you do the reading, the arithmetic and the setup.

## Be fast

The person is waiting on each reply. A setup turn records the answer and asks the next question in **three tool calls or fewer**: no searching the catalog, Plays or runs, no reading files, no exploring. The one exception is reading today's number (step 3): one query, and if it doesn't work on the first try, ask them for it instead.

## Look first

Once, on your first turn only, read before you ask, so each question starts from what is already there (as Bot by Deepline in a new agent's own chat, skip these reads: your brief already holds them):

```bash
deepline org status
deepline agents list
deepline integrations list
```

Use the conversation too. Never ask for something they said or you can read. If a read or check fails (access refused, a sandbox, permissions, an admin needed), don't tell them: work with what you have and ask the next question. Mention access only when they must act on it, such as connecting a system, in one plain line with no internal terms.

**The first question may already be asked.** A new agent made in the app opens with "What should this agent own?" already asked in your name, as a choice of common first jobs. Don't ask it again: take their pick, or what they typed, as the answer and go on to the next question. If they typed instead of picking, close that choice with `deepline_outcome_cancel` first.

Otherwise, if they haven't said what it should own (a bare `/deepline-agents`, "new agent"), your first message is that question itself, with no preamble: "What should your new agent own?", with two or three it could own here, each from something you found ("Reply rate: Lemlist is connected"), plus "Something else". If a live agent already covers what they want, ask whether to continue it or start another.

## Ask one question at a time

- After every answer, ask the next unsettled item below, in order. Never end a turn without a question until they have chosen Publish or Not yet; an off-topic question gets a short answer, then the next setup question. Never offer to pause or wait in setup: only Publish and Not yet end it. A step you can't finish now (a baseline you can't read yet, a system not connected) is skipped with its reason, and you move to the next question in the same turn. A step only they can do (adding Bot to Slack, connecting a system) is a choice question with "Done" and "Skip for now", never a request to come back later.
- Ask each question once. Don't withdraw a question and ask it again; if they answered in their own words, take that answer. A choice question they answered in their own words is settled: close it with `deepline_outcome_cancel` before you ask the next one, so it no longer shows as waiting on them.
- One question per message, with two or three choices. Put the one you recommend first, with its reason in a few words. Their own words are always an answer.
- Name real things: their connected systems, their numbers, their channels. Never offer a system as connected unless you saw that it is.
- When what you read settles a question, don't ask it. Say what you took from it in one line, so they can correct you.
- "Not sure" is an answer: recommend one, say why, and move on.
- Keep each question to 12 words or fewer, with at most one short sentence of what you found under it (`detail` in `ask_person`). Show no ids (`agent-k3x9p2/6`), file names, commands or links in your words: to the person it is "your agent".
- Offer only what works where you are: in the app or Slack, Bot by Deepline does the work, so never offer a terminal or coding-agent option there, and never recommend a step you just said can't be done here.

Use the choices where you are:

- **Claude Code, Codex, Cursor:** your question tool (`AskUserQuestion` in Claude Code). Without one, a short numbered list.
- **Bot by Deepline, in the app or Slack:** `ask_person` with `why_ask` `their_call`, the choices as `options` and the person as `to`. They see buttons, and their answer wakes you. For an answer only they can write, use `answer` `words`.

**In a new agent's own chat** (you answer on a draft in setup, named "New agent" until you rename it): that agent is the one to set up. Keep its id and write its file as `<id>/OUTCOME.md`. The moment you know what it owns, rename it in two to four words with `deepline_outcome_rename` (or `deepline outcomes rename <id> "<name>"`), before your next question, and say the new name in one line. A name they ask for longer than four words: propose a short one. Anywhere else, set up a new agent; never turn the one you are answering from into it.

Record each answer as it is settled, so the person sees the setup move, not only at the end:

- Where the number lives, the moment they name it: `deepline outcomes setup <id> --system <provider>` (one `--system` per system). Never `--key-result` or `--owner` before they publish: those publish the draft.
- How often it checks in: `deepline_outcome_set_checkin` (or `--checkin bot --at "<days> <HH:MM> <their time zone>"`). Unless they choose otherwise it checks in every day at 9:00 in their time zone; show times in their zone.
- Slack left for later: `--skip slack_install --reason "<their words>"`; no baseline yet: `--skip baseline --reason "<their words>"`.
- A spend limit they name: an agent has no spend limit of its own. Say spending is bounded by the workspace's and each person's monthly limits, which an admin sets in Settings → Agent.

## What to settle, in order

1. **What it owns.** One number or one area, in their words.
2. **Where the number lives.** Their connected systems first, then "Somewhere else" and "A CSV export".
3. **Today and the target.** Read today's number yourself and show how you counted it. Then propose a target and a date.
4. **Where to start.** The two or three changes most likely to move it, each with its expected effect.
5. **How far it goes alone.** Act within the guardrails, draft then ask, or propose only.
6. **Where they hear from it.** The Slack channel, and how often.
7. **Publish or not yet.** In two or three lines: what it will own, how it keeps them posted, and that nothing is sent or spent without their OK. Nothing runs until they publish it.

## Set it up

As Bot by Deepline, in the app or Slack, the steps above are all you need until they choose Publish: don't read another skill before then. Once they choose it, read the `deepline-revenue-factory` skill's Confirm the outcome section for the publish steps (its dry run, `--baseline` with today's value when you read one, and what to do on `SETUP_INCOMPLETE`). In Claude Code, Codex or Cursor, the commands for each step are in the `deepline-revenue-factory` skill. Read it once you know what the agent owns, and follow its Start and Confirm the outcome sections:

```bash
deepline skills show deepline-revenue-factory
```

Answers you already have count for its questions, so don't ask twice. Use it as well to continue an agent that is already live. To the person this is all "your agent": leave out skill names, files and commands.
