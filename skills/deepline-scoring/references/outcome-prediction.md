# Predict a measured outcome

Win/loss scoring asks "which accounts look like our past wins?" This path asks a different question: "how big is the number we care about for each account?" Examples: revenue per restaurant, support contacts per month, seats, card spend, locations, hiring volume.

The plan: find accounts where the real number is known, test many cheap signals against those known numbers, and keep the simplest model that gets close.

Contents: when to use · 1 the target · 2 known answers · 3 research signals · 4 features · 5 test signals · 6 test models · 7 decide · example · common mistakes

## When to use this path

| The customer asks… | Use |
| --- | --- |
| "Which accounts look like our wins?" (fit, propensity, tiers) | Win/loss: [scorecard training](scorecard-training.md) |
| "How much revenue / volume / headcount does each one have?" | This file |
| "Rank prospects by how big the opportunity is" | This file for the size, then fit as a separate column |
| "Which of these will raise / churn / post a job soon?" | Win/loss path. That is a yes/no question, not a number. Step 3 below (research for signals) still applies, and never use the source of the yes/no answer as a signal: if Form D filings define "raised", Form D fields can't be features |

Keep size and fit as separate columns. A big company that never buys is still big, and mixing the two hides which one moved the ranking.

## 1. Define the target

Write it as a unit, a time period and who it is for: "customer contacts per month per US brand", "yearly revenue per restaurant location". Pick the level (whole chain or single location) before collecting anything, because each needs different data.

Size numbers range from tiny to huge, so model `log10(target)` and describe misses as "off by 2x" rather than in dollars. Dollar averages get swamped by the few biggest accounts. Log targets must be positive. For counts that can be zero, either add 1 before the log and say so in the report, or use `--no-log`. With `--no-log` the script reports average miss (`mae`) and R² instead of multiples, so put those in the report table in place of "typical miss" and "within 2x".

## 2. Find known answers

You need the real number for at least 50 accounts, ideally 150 or more, across every segment you will score. Look in private data first (CRM fields, billing, the customer's own customers). If that's not enough, run the `deepline-research` search with the target as the goal. Regulators and public filings publish more counts than people expect.

| Outcome | Public sources that have worked |
| --- | --- |
| Consumer support volume | CFPB complaints, DOT airline complaints, BBB complaint counts, vendor case studies that share real volumes |
| Bank and card size | FDIC call reports (balances, deposits, branches) |
| Small-business revenue | PPP loan amounts (tracks payroll), card-revenue estimates, franchise disclosure documents (Item 19), public filings |
| Headcount | LinkedIn employee counts, checked against filings for public companies |

Often the known answer is a stand-in, like complaints instead of total contacts. That only works if the stand-in is a steady share of the real number. Use a few real disclosed numbers to set the ratio, and write the ratio down. Save each answer's source, date and how you matched it to the account. Matching the wrong company is the most common way results look better than they are.

## 3. Use research to find signals

Most signals you test will fail, and the ones that work are often ones nobody guessed. In the example below, social follower counts looked promising and added nothing, while bank card balances (which nobody suggested at first) cut the typical miss from 2.0x to 1.5x. A list written from memory only has the obvious ideas, so build it from research.

**This step is required, including for "backtest what we have" and planning-only requests.** Free web search and free `deepline search` catalog lookups are not provider calls and are expected when the user says "no provider calls", unless the user also forbids web access or limits you to supplied data. Respect any ban on paid tools or collection. Any list of signals to test or collect next must come from research. If research is forbidden or unavailable, label the list "not researched" in the report.

Read the `deepline-research` skill and run its search with the goal "what public data tracks <target> for <type of business>?" Search every group below, and note each idea's source, how it joins to the account, its cost and how many accounts it will cover:

| Group | What to look for |
| --- | --- |
| Demand and size | Web traffic, searches for the brand plus "customer service" / "phone number" / "menu", app ratings, page views |
| Operations | Hours, locations, staff by role, job posts, outsourcing mentions, phone or software platform |
| Money | Loans (PPP), card-spend estimates, filings, regulator reports, price level, order size |
| Reputation | Review counts and growth on each site, complaint records, ratings |
| Public records | Licenses, permits, inspections, government data by NPI, USDOT, FDIC number, NAICS code or address |
| Category | Vertical, business type, chain or independent, B2B or B2C (tagged with Jev in step 4) |
| Industry-specific | Whatever research finds that only this type of business has: lost bags for airlines, card balances for banks, delivery apps for restaurants |

Aim for 20 to 40 ideas across at least five groups. The industry-specific row usually has the winners, and only research fills it. If only web search is allowed, still run at least two searches per group, and open the best result pages rather than relying on snippets.

Keep the results in a signal ledger, saved next to the report:

| Signal | Group | Source | Joins on | Expected coverage | Cost | Collected? |
| --- | --- | --- | --- | --- | --- | --- |

Then find the tool for each idea with `deepline search "<account identifier> -> <signal>"`, try one or two rows per tool, and collect for the known-answer accounts first. Keep the raw responses. Note how many accounts each signal covers: a signal found for only 20% of accounts can't carry the model, however well it matches. In the final report, list every idea from research, including ones you couldn't collect and why, so the next run starts from the full list.

## 4. Turn evidence into features

Numbers go in as numbers. Yes/no and category judgments ("serves alcohol", "chain or independent", "B2B or B2C") come from [Jev feature extraction](jev-feature-extraction.md) as fixed choices, not free text. Growth needs two readings at known dates. Leave unknown cells blank. The script fills gaps with the median from the training rows only, and adds a "missing" column so a gap is never read as zero.

## 5. Test each signal against the known answers

```bash
$V scripts/train_outcome_model.py --input features.csv --target revenue_usd --id place_id \
   --segment vertical --group parent_id --out-dir runs/outcome-v1
```

`signals.json` ranks every signal by how well it tracks the target (Spearman correlation), both overall and within each segment. The within-segment number is the one that counts. A signal that only tells fine dining apart from cafés just repeats the segment. A signal that works inside each segment is a good candidate, not proof. These numbers use every labeled row, so pick signals on one part of the data and confirm them on another.

## 6. Test models

The same run tries three models (ridge, random forest, gradient boosting) on the same held-out splits. Related accounts that share a `--group` value, like locations of one franchise, always stay on the same side of a split. Each model is compared to two simple guesses: the overall median and the median for the account's segment.

`models.json` shows the typical miss and the share within 2x and 3x, overall and per segment. A segment absent from a training fold uses that fold's overall median as its segment guess. `predictions.csv` has a held-out prediction for every labeled row, so you can look at the worst misses. Rows with a blank target go to `predictions_unlabeled.csv`, scored by the best model refit on every labeled row, with its backtest typical miss on each row. The script writes that file only when the best model beats the simple guess (`best_beats_baseline` in `models.json`). Otherwise deliver the segment median and say no model beat it.

Keep a model only if it beats the segment-median guess. If a simple formula (segment multiplier × size signal^b) does about as well as the complex model, use the formula: the customer can read it, check it and push back on it.

Lock the signals, the model, the segment definitions and any transforms before the final test. The cross-validation results used to choose among models are not an untouched final test; evaluate the chosen approach on separate held-out data. If you group segments after looking at the data, say so and check the grouping on rows it was not built from. Re-running after looking at the test misses turns the test into training.

## 7. Decide and deliver

Every report includes the table below, filled from `models.json`, plus the items after it:

| Population | Model | Typical miss | Within 2x |
| --- | --- | --- | --- |
| Overall | Overall median guess | | |
| Overall | Segment median guess | | |
| Overall | Best model | | |
| Each segment | Overall median guess | | |
| Each segment | Segment median guess | | |
| Each segment | Best model | | |

Fill all three rows for every segment, including its within-2x shares. Report the size thirds separately in the same format. If no segment is specified, there is no segment-median guess.

- **Overall and per segment:** typical miss and share within 2x, for the best model and both simple guesses.
- **By size:** the same numbers for the smallest, middle and largest third (`by_size_band` in `models.json`). Size models usually miss the ends most.
- **Is the gain real?** Compute a bootstrap range for the gain over the segment-median guess separately; the script does not provide one. Resample parent groups together when accounts are related. If the range includes zero, say the gain is not proven.
- **Small samples:** show how many rows each segment has and treat small segments as rough. The script needs at least four labeled rows per split; under about 50 rows, write your own leave-one-out check. As a rough guide, a correlation needs to be about 0.4 at 25 rows, 0.28 at 50 and 0.2 at 100 to stand out from chance. That is a guide, not proof. It also holds for one signal tested once. Test 30 signals and one or two will clear it by luck, so confirm any winner on rows you did not use to pick it.
- **Mixed answer sources:** when known answers come from sources of different quality (a champion's rough counts and public filings), run a separate backtest for each source and report each in its own rows of the table before combining them. If research finds no public count for the outcome, pick a stand-in for one part of it (hires for employment contracts, federal awards for government contracts), run a backtest against that stand-in as its own answer source, and say no direct public count exists.
- **The signal ledger** from step 3, including signals not collected.
- Segments with no known answers, marked "estimated from similar segments."

Then pick the next step:

- **Good enough** (beats the simple guesses, miss small enough for the decision): score everyone with a checked Play per [scoring delivery](scoring-delivery.md).
- **One segment fails:** find known answers for it first, or rank it separately.
- **Nothing beats the simple guess:** the signals don't measure the outcome. Research more signals (step 3) or find better answers (step 2) before tuning models.

## Example: support contacts per company

A support-volume study for a customer-support software vendor followed this path. Target: customer contacts per month per US brand. Known answers: CFPB complaints for 70 finance companies, DOT complaints for 12 airlines, BBB counts for 16 retailers, FDIC reports for 20 banks, and 5 companies that shared real contact volumes, which set the level (about one complaint per thousand contacts). Of 30 signals tested, web traffic and support searches held up. For banks, card balances worked better than traffic (typical miss 2.0x down to 1.5x). Social follower counts added nothing once traffic and industry were in. The final model was a formula anyone can read: industry multiplier × visits^0.4 × a small support-staff term × an outsourcing flag.

## Common mistakes

- **The known answer is a stand-in.** Complaints, reviews and PPP loans each capture only part of the real number, and the part differs by segment (unhappy fintech customers post on Trustpilot, not the CFPB). Set the ratio per segment.
- **Everything tracks size.** Followers, employees and traffic all go up with company size. Ask what a signal adds beyond the best size signal and the segment, not how well it matches on its own.
- **Related accounts leak between splits.** Locations of one franchise behave alike. Group them by parent.
- **New data, old answers.** A 2026 review count against 2024 revenue shows a link, not a forecast. Say which one you ran.
