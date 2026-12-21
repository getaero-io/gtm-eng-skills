---
name: icp-spotcheck
description: Tinder-style ICP spot check for Claude and Codex. Builds a swipe deck (a Claude artifact, or a local page that writes reviews to disk and can sync them to Deepline) where each card looks like the top of the person's LinkedIn profile (banner, photo, headline, company logo), with what their company actually does, its size and funding, their role, tenure and seniority, and their About. The reviewer swipes or just talks ("good fit, RevOps lead at a funded SaaS" / "nah, one-person agency"); Claude reads what they said, swipes for them and keeps the reason. The labels then train the Play's ICP filter. Use for "/icp-spotcheck", "tinder ICP spot check", "swipe on these leads", "train my ICP filter", "spot check my monitor", or thumbs up / down on any Play that judges people.
---

# ICP spot check

## Quick Start

```bash
npm install -g deepline
deepline -h
```

Turn "is this our ICP?" into a few minutes of swiping, or just talking, and make the Play learn from it.

The loop: **pick unsure people → build cards → swipe or talk → save labels with reasons → learn rules with a strong model → qualifier applies them → measure → repeat.**

You (the agent) build everything. The person only reviews. Reproduce the deck in `templates/deck/index.html` as it is: its layout, copy, colors and behavior were tuned with real users. Change only what the steps below say to change.

For a local review of an existing deck or supplied cards, go straight to step 3. Use `--local-only` for a demo or a review without Deepline sync. If the user asks for results midway, go to step 4 and read the file directly.

## 0. Before you start

1. Load the `deepline-gtm` skill. Check `deepline auth status` and `deepline billing balance`.
2. Find the Play to train (often the one from `/deepline-gtm set up social monitoring`). Read it: `deepline plays get <play> --source`. Note:
   - the dataset **table** (`storage.<play>_<dataset>`, `-` → `_`) and its **row key**;
   - a stable **person key** (LinkedIn slug);
   - the **probability column** the qualifier writes (0..1) and its **threshold**;
   - the **LinkedIn profile URL** column, and, if the rows come from a signal, the signal text (e.g. "Reacted to Jai's post") and the post URL.
3. If the Play has no probability column, add one first (an `ai_evaluate` boolean `is_icp` gives `probability`).

## 1. Pick who to review

Query 30–50 people nobody has labeled yet, **closest to the threshold first** (those teach the filter most). Exclude anyone already in `storage.icp_labels` (if it exists).

Map each row to the cards Play input: `key`, `person_key`, `person_url`, `person_name`, `headline`, `company`, `platform`, `signal_type`, `signal_detail`, `evidence_url`, `p`. Leave `signal_detail` empty for rows that did not come from a signal: the card shows "Why they're here" only when it is set.

## 2. Build the cards (paid: say the cost first)

`templates/icp-deck-cards.play.ts` does, per person: LinkedIn profile → company LinkedIn page → company website (or its LinkedIn text when there is no site) → a plain one-sentence "what they actually do" → funding. Roughly 0.03–0.08 credits a person; quote it for the batch before running.

```bash
deepline plays check icp-deck-cards.play.ts
deepline run icp-deck-cards.play.ts --input "$(cat people.json)" --json-out cards-output.json
```

`people.json` is `{"people": [...]}`. Read the output before building the deck. People who came from X get their X photo, banner and bio, and the Play tries to find their LinkedIn from the name and company in their bio. `build_deck.py` leaves out anyone with too little to judge (no LinkedIn details, no company summary, and no role plus company) and says who; a card with only a name teaches the filter nothing. Expect some companies with no funding found: that does not prove they are unfunded, so never claim it.

## 3. Build the deck

Use a dedicated folder for each deck. Reuse that folder to resume. For new cards, run

```bash
python3 scripts/build_deck.py cards-output.json ./icp-deck
```

It copies the template, downloads every photo, banner and logo into `icp-deck/img/`, writes `icp-deck/cards.json`, and prints the file list. Set `THRESHOLD` near the top of the script in `icp-deck/index.html` to the Play's threshold. Keep everything else.

Pick the delivery method before sharing the deck.

| You are                                                 | Use                                   | Where swipes go                                                                             |
| ------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------- |
| Claude (Claude Code, Claude app) with the Artifact tool | **A. Claude artifact**                | The artifact's database; one **Send to Claude** click hands them to you to save in Deepline |
| Local review with an agent, including Codex demos       | **B. Local page** with `--local-only` | `icp-deck/reviews.json` on this machine                                                     |
| Live Deepline labeling                                  | **B. Local page** with `--save-play`  | `icp-deck/swipes.json` and the save Play                                                    |

For Deepline sync or artifact training, publish the save Play once (`deepline plays check` → `deepline plays publish templates/icp-swipe-save.play.ts`) and note its full name from `deepline plays list` (usually `<workspace>/icp-swipe-save`).

### A. Claude artifact

Publish with the Artifact tool:

- `file_path`: `icp-deck/index.html`; `root`: `icp-deck`; `files`: the list the script printed; `icon`: `cards`.
- `capabilities`: `{"db": {}, "dictation": {}, "sample": {}, "room": {}}`. `db` keeps each swipe, `dictation` is the Talk button, `sample` lets Claude read what the reviewer said, `room` powers **Send to Claude**. Without `sample` the page reads the sentence for words like good, bad, yes, no.
- Later rounds: publish to the **same artifact URL** (pass `url`) so earlier swipes stay with it.

### B. Local page (Codex and anyone else)

For an existing or custom deck, verify that it reads `/api/swipes` and uses the returned `write_base` for the card list (`/cards`), saves and Undo. If it only uses browser storage, preserve the original file and build a separate server-backed deck from the same cards. Use the original deck’s transfer control or export to recover earlier reviews before continuing.

Run the server in the background. Give the reviewer the printed loopback URL so each decision and Undo reaches disk. Keep the absolute reviews path printed at startup. Use a free `--port` if another deck is running. Stop the server when the reviewer is done.

For a local review, run

```bash
python3 scripts/serve_deck.py ./icp-deck --local-only
```

This mode saves `reviews.json`, uses keyword matching for spoken answers and makes no Deepline calls. The file stays separate from the upload queue. Share the server URL even for custom decks. Opening a standalone HTML file leaves swipes in browser storage unless it has its own transfer control.

For live sync, run

```bash
python3 scripts/serve_deck.py ./icp-deck --save-play <workspace>/icp-swipe-save --reviewer "<their name>"
```

This mode writes `swipes.json`, sends labels to Deepline in batches, retries failed syncs and removes labels on Undo. Chrome provides speech recognition. Interpreting spoken answers with Deepline's `ai_inference` costs about 0.07 credits per answer.

### Tell the person, briefly

- **Hands-free mode:** tap Talk once and keep going card after card. Say anything, like "good fit, growth lead at a large tech company" or "nah, one-person agency". After a short pause it decides good or bad fit, swipes, and saves the reason. "Unsure" or "maybe" marks a borderline person without training on them; "undo" and "skip" also work. The first time, the browser asks for the mic.
- **Or click:** Good fit saves right away; Bad fit asks why (blank is fine); Unsure records a borderline person. Keys: ← → pick, ↓ or U unsure, Enter save, Backspace undo, S skip.
- The mic turns off when they click away. The name and the company link to LinkedIn; "Why they're here" links to the post.
- **Download reviews** in the header saves a JSON copy after the first verdict. Keep reviewing from the same card. Each download includes all current verdicts and reasons, including Unsure, and leaves out skipped, undone and unfinished reviews.
- A short **How it works** screen opens the first time (and from the header). **Finish** ends the session anytime and shows a summary; in the artifact that screen has **Send to Claude**, and on the local page wait for pending writes and check for save errors.

## 4. Save the labels

Read the current deck's reviews directly when the person asks, even midway. Each JSON file maps card IDs to the latest verdict and reason. Use the current snapshot so Undo takes effect and repeat reads don't double-count people. Keep Unsure separate from training labels.

- **Local review** — read `icp-deck/reviews.json`. Summarize the reviews or derive rules locally. Stop here unless the user wants Deepline training.
- **Live sync** — read `icp-deck/swipes.json`. Check sync with `deepline db query --sql "select verdict, count(*) from storage.icp_labels group by 1"`.
- **Standalone file** — use its transfer control if present. Otherwise ask for **Download reviews** unless you can verify that an export reflects the latest swipe or Undo. Check the card IDs against this deck.

**Artifact:** when Send to Claude arrives (a message from the page with `request: "save_icp_labels"`), or they say they are done, read the swipes: `ArtifactData` `list` on collection `swipes` (one document per card: `verdict`, `reason`, `person_key`, `signal_key`, `person_name`, `headline`, `title`, `company`, `what_they_do`, `business_type`, `funding`, `seniority`, `company_size`, `signal_type`, `model_probability`). Pass all of them through: the learner reads seniority, size and funding. Save the good and bad fits:

```bash
deepline run <workspace>/icp-swipe-save --input '{"swipes": [...], "reviewer": "<their name>"}'
```

Send to Claude can arrive several times: the deck suggests it every 20 reviews (so a reviewer who stops midway loses nothing) and again at Finish. Each time, save all good and bad fits; the save is an upsert, so repeats are safe. At the start of every later run of this skill, check the artifact for swipes newer than the last save and save those first, so a forgotten Send never loses work.

Either way: the save Play upserts `storage.icp_labels`, one row per person (a later swipe replaces an earlier one; `remove` un-labels). `unsure` is never saved as a label. Mention how many there were, since a pile of unsure people often means the ICP itself needs a decision.

## 5. Teach the Play

Run `templates/icp-learn.play.ts` after every save (publish it once). One strong-model pass (Claude Opus 5.5 by default; pass `model` to change it) reads every label: the verdict, the reviewer's own words, and what the card showed (title, seniority, company, size, funding, what the company does). It returns ICP rules with evidence:

- **Explicit:** something the reviewer said, even once. "Remove her, she's an intern" becomes "Exclude interns and students" immediately. Never wait for a pattern to repeat; their words are the ground truth.
- **Inferred:** a pattern the reviewer didn't state (e.g. every one-person agency was a bad fit), with a confidence. Active at 80%+; below that it's saved as _proposed_.

Before saving, it **backtests**: it re-judges past labels with the new rules and with the current ones, and saves only if the new rules match the reviewer at least as well. Rules land in `storage.icp_rules` (scoped by `icp`, default `"default"`), and older rules are retired, not deleted.

```bash
deepline run <workspace>/icp-learn --input '{"icp": "default"}'
```

Show the person the result in plain words: the summary, the active rules (marked "you said" or "pattern"), the proposed ones to approve or drop, and the backtest ("matched you on 88% of past labels"). To approve a proposed rule, set its `status` to `active` (or rerun with their correction as a new label).

**Hook the Play's qualifier up once** so every run uses the latest learning with no code changes:

1. Read active rules: `select kind, rule from storage.icp_rules where icp = '<profile>' and status = 'active'`, and pass them in the `ai_evaluate` `state` as `rules`.
2. Read up to ~24 recent labels, balanced between good and bad fits, and pass them as `examples: [{ person, title, company, company_does, label, reason }]`.
3. Add to the instructions: _"When `rules` is present, it is the ICP rubric learned from a teammate's labels: apply every rule. `examples` holds labeled people with their reasons: follow that pattern."_

The social monitoring template already does all three. Different buyers per workflow? Give each its own `icp` profile.

## 6. Measure

The deck shows only a progress bar colored by fit, not a fit and unsure. Measure the filter yourself from the saved labels: the share of fit / not-fit labels where the qualifier's call at the threshold matched the reviewer (leave unsure out). Compare it with the previous round's labels.

## Rules

- Never label for the person; their verdicts and reasons are the ground truth.
- Never contact, enroll or send to anyone from this skill.
- Quote the cards Play's cost before running it on more than ~10 people.
- Don't put the post text on the card: the decision is about who the person is and where they work.
- In `ai_inference` calls, put instructions in the user message; a `system` message is rejected.
