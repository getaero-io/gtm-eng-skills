---
name: setup-social-monitoring
description: Set up a daily Deepline workflow that monitors X and LinkedIn for qualified ICP buyers who engage with your content, view your LinkedIn profile, mention your brand, complain about a competitor, or ask about a problem you solve. Writes and schedules the Play, deploys the engagement monitors, posts a Slack digest, and hands off to icp-spotcheck to train the ICP filter. Use for "/setup-social-monitoring", "monitor social for ICP", "social listening", "track who engages with my posts", "find people complaining about my competitor", or "brand mention alerts".
---

# /setup-social-monitoring

## Quick Start

```bash
npm install -g deepline
deepline -h
```

Build a production social signal monitor on Deepline in one sitting. You (the agent) write and run everything; the person answers a few questions, approves spend, and spot-checks results.

**Outcome:** a daily Play (`social-signals-monitor`) that lands every signal in `storage.social_signals_monitor_signals`, judges ICP fit, and posts a Slack digest. Then a swipe deck to train it.

## 0. Ready the workspace

1. Load the `deepline-gtm` skill. Run `deepline auth status` and `deepline billing balance`.
2. Note which integrations are connected (`deepline search "lemlist signals"`, `deepline search "slack post message"`). Slack is needed for the digest; lemlist only for profile views.

## 1. Ask for the config (one round, plain questions)

Collect, in the person's words:

| Ask | Used for |
|---|---|
| Brand name, website, what you sell in one line, your X handles | brand mention search + relevance check |
| 2–5 competitors | competitor complaint search |
| The problem you solve, and 3–8 phrases buyers use when they ask about it | problem-question search |
| Who your ICP is (titles, company type, size) and who it is NOT | the ICP judge |
| LinkedIn profile URLs whose posts matter (founder, execs) and the company domain | engagement monitors |
| Your team's names and handles | so your own team is never a lead |
| Slack channel to post the digest in, and who to tag | digest |
| Do you use lemlist with LinkedIn connected? | profile views (optional) |

Propose search queries yourself from their answers, show them, and adjust once. Keep X queries to quoted phrases with intent words (`recommend`, `anyone use`, `alternative`, `switching`). X search covers public posts Google has indexed, so X operators like `-filter:retweets` and `lang:en` do nothing.

## 2. Turn on the engagement monitors (paid per finding: get approval)

Engagement comes from Deepline's native monitors, which stream into the warehouse:

```bash
deepline describe deepline_native.contact_social_engagements   # who engages with a person's posts
deepline describe deepline_native.company_social_engagements   # who engages with a company's posts
```

Quote the live price from `describe` (it is per accepted finding, no deploy fee), how many profiles, and a rough monthly estimate. Deploy only after a clear yes:

```bash
deepline monitors deploy '{"key":"founder-engagements","tool":"deepline_native.contact_radar","payload":{"profile_url":"<linkedin url>","domain":"<company domain>","radar_type":"contact_social_engagements"}}'
deepline monitors deploy '{"key":"company-engagements","tool":"deepline_native.company_radar","payload":{"domain":"<company domain>","radar_type":"company_social_engagements"}}'
```

**Profile views (optional, lemlist):** lemlist Signal Agents have a `linkedinProfileViews` type that tracks who viewed the profiles of team members whose LinkedIn is connected to lemlist. Create it in lemlist (or through the lemlist tools) and confirm its price with the person first. Then set `profileViews.enabled = true` and fill `memberNames` with `{ "<lemlist usr_ id>": "<first name>" }`. Be honest in any copy: profile views come from lemlist, not Deepline.

## 3. Write the Play

Copy `templates/social-signals-monitor.play.ts` and fill the `CONFIG` block from step 1. Do not change the output columns: the swipe deck, scoring and outreach steps read them.

```bash
deepline plays check social-signals-monitor.play.ts
deepline run social-signals-monitor.play.ts --input '{"lookback_hours":48,"slack_channel":""}'   # dry run: an empty channel skips Slack
```

Read the run as the person would: which signals came in, who passed, who did not, and why. Fix noisy queries before scheduling (a query that returns mostly "Not relevant" rows is wasting money). Cost is mostly the searches (fractions of a cent per result) plus the judge (≈0.003 credits per signal); `billing.maxCreditsPerRun` caps a run.

Optional backfill so there is something to review today: run once with `"lookback_hours": 336` (14 days of engagement; searches only cover the last day). Say the estimated cost first.

## 4. Schedule it and post the digest

Set `CONFIG.slack.channel` (a channel ID) and `CONFIG.slack.mentionUserId` (a Slack user ID to tag), then publish. The template's cron runs daily at 8:00 America/New_York; change it if they want.

```bash
deepline plays publish social-signals-monitor.play.ts
deepline run social-signals-monitor --input '{"lookback_hours":26}'   # first real digest
```

## 5. Train the ICP filter

Hand off to the **icp-spotcheck** skill (`/icp-spotcheck`) so the person can review real results by swiping or talking:

- source table `storage.social_signals_monitor_signals`, row key `key`, person key `person_key`, LinkedIn URL `person_url`
- probability `icp_probability`, threshold `CONFIG.icpThreshold`, extra filter `real_question is true`
- signal text `signal_detail`, post link `evidence_url` (the card shows them as "Why they're here")

This template already reads `storage.icp_labels` as examples on every run, so saved labels take effect on the next run with no code change.

## 6. What to do with the signals (offer, do not assume)

Since the Play is code, it can do anything next. Offer the options and let them pick:

- **Recommended:** keep everyone in the Deepline database and add a **signal scoring model** that adds up each person's signals (with points that fade over time) and only triggers outreach once someone passes a threshold.
- Send qualified people straight to a sequencer (lemlist, Smartlead, Instantly, HubSpot sequences…): search for the tool (`deepline search "add contacts to <tool> campaign"`), always run the team's suppression or do-not-contact rules first, and start in preview mode.

## Rules

- Never deploy a paid monitor, activate a paid signal agent, or add anyone to a live campaign without an explicit yes on scope and price.
- Never present a source as Deepline's when it is a partner's (lemlist profile views).
- The person's team is never a lead: fill `CONFIG.team`.
- Finish with the Deepline final-message format from `deepline-gtm`: run link, counts by signal type, spend, next step.
