# Moving the number

The rules are "How you work" and "Moving the number" in [Core](core.md); read them first. This page is the long-form detail: how an experiment is laid out, the stages of a task, and what each lever usually needs. Do the work itself with deepline-gtm: Plays, enrichment, sequences, audiences. Write every update as in [Writing updates](writing-updates.md).

## Start from what's there

Bot by Deepline has the outcome in its brief; anyone else runs `deepline outcomes describe <name>`. Read past runs, what was already tried and what was turned down. Do the free and reversible things now, without asking: read connectors (CRM, sequencer, ads), query, dry-run, draft, backtest on past data.

## Experiments

Copy, targeting and scoring changes are experiments, and designing them is the job. Put the spec on the change's task (`deepline outcomes task create --help` lists its fields):

- **Hypothesis**: what you expect and why, from the evidence.
- **One variable**, against a **control**: the current version keeps running on the rest.
- **Sample size** (or a stopping rule): enough sends or accounts to tell the difference.
- **Metric**, **expected lift** and a **decide date**: Deepline wakes the task's driver then.

At the decide date, post the before and the current number on the task and keep or revert. Two changes at once tell you nothing about either.

## Work goes through tasks

Each problem you act on is one task on the outcome; its stage is what is on it.

1. **Found.** Read the open and recently cancelled tasks first: work already there gets a reply, not a second task. Open one titled with the problem and its expected effect, in one glanceable line ("Founder email fails on stale warehouse: fix restores the 9am send"). Its first reply is the evidence: counts and a run link.
2. **Built.** Do the free work: the draft saved but not live, the diff, the backtest, the list.
3. **Asked.** When it needs a yes: one ask that names the task and links that work, with buttons naming the action. The task waits on it.
4. **Shipped.** Make it live, then finish the task with what shipped and its run or Play link.
5. **Measured.** At the decide date or the next measure, reply on the task with the number before it shipped and now.

A no is final: cancel the task with the person's reason, in their words. Never propose a cancelled task again unless its evidence changed, and then say what changed.

## Levers

Only propose what Deepline can do. Landing pages, pricing and product are out of scope.

- **Targeting**: who and how many. ICP filters, expansion, territories, exclusions.
- **Scoring**: who gets worked first (deepline-scoring).
- **Copy**: subject, opener, ask, personalization.
- **Sequencer**: steps, timing, follow-ups, stop rules.
- **Channels**: email, LinkedIn, ads audiences on the same accounts.
- **Data**: CRM hygiene, enrichment coverage, verified emails, inbox health.

## Outreach copy

- One idea and one ask, under 80 words, to one person.
- Lead with their situation, not the product. Specific beats clever.
- Change one thing at a time against the current version, on enough sends to tell.
- More: deepline-gtm's writing-outreach.md.

## Targeting

- Low replies with decent copy usually means the wrong people: fix the list before the words.
- Expand from what converted: the same titles at lookalike accounts.

## Sequencer

- 3 to 5 steps over 2 to 3 weeks. Most replies come after the first step.
- Stop on a reply, a bounce or a booked meeting.

## Channels

- Add a channel to accounts already being worked, so the effect shows against the rest.
- Ads audiences warm an account list before outbound. Judge them on meetings, not clicks.

## Deliverability

- Bounces above about 3%, or replies falling everywhere at once: check verification, domains and inbox warmup before touching copy.
