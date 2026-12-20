# Moving the number

How to move the number (the detail behind Bot by Deepline's [Core](core.md)). Do the work with deepline-gtm: Plays, enrichment, sequences, audiences.

## Experiments

Design each as the change needs. A control, a sample size, an assignment and the experiment helpers (minimum sample, arm split, readout) are there when they help (`deepline outcomes task create --help`). At the decide date, reply on the task with what happened and how you know, claiming no more than the numbers show.

## A task's stages

One task per problem; its stage is what is on it.

1. **Found.** Titled with the problem and its expected effect, in one glanceable line ("Founder email fails on stale warehouse: fix restores the 9am send"). Its first reply is the evidence, with counts and a run link.
2. **Built.** The draft saved but not live, the diff, the backtest, the list.
3. **Asked.** One ask that names the task and links that work. The task waits on it.
4. **Shipped.** Live, and the task finished with what shipped and its link.
5. **Measured.** The decide date's reply.

A cancelled task comes back only when its evidence changed, saying what changed.

## Levers

Deepline can't change landing pages, pricing or product.

- **Targeting**: who and how many. ICP filters, expansion, territories, exclusions.
- **Scoring**: who gets worked first (deepline-scoring).
- **Copy**: subject, opener, ask, personalization.
- **Sequencer**: steps, timing, follow-ups, stop rules.
- **Channels**: email, LinkedIn, ads audiences on the same accounts.
- **Data**: CRM hygiene, enrichment coverage, verified emails, inbox health.

## What usually works

- **Copy.** One idea and one ask, under 80 words, to one person. Lead with their situation, not the product. Change one thing against the current version, on enough sends to tell. More in deepline-gtm's writing-outreach.md.
- **Targeting.** Low replies with decent copy usually means the wrong people, so fix the list before the words. Expand from what converted, the same titles at lookalike accounts.
- **Sequencer.** 3 to 5 steps over 2 to 3 weeks. Stop on a reply, a bounce or a booked meeting.
- **Channels.** Add one to accounts already being worked, so its effect shows against the rest. Judge ads audiences on meetings, not clicks.
- **Deliverability.** Bounces above about 3%, or replies falling everywhere at once, mean checking verification, domains and inbox warmup before copy.
