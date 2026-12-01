# ContactOut hashed identifiers

<!-- skill-tool-field: aviato_hash -- Existing per-provider hash output column, not a callable tool. -->
<!-- skill-tool-field: limadata_hash -- Existing per-provider hash output column, not a callable tool. -->

Read this before planning or running a ContactOut hashed-identifier pass. It behaves unlike the per-row providers in this skill, and the differences cost money.

## Contents

- [Where it sits in the waterfall](#where-it-sits-in-the-waterfall)
- [What it costs](#what-it-costs)
- [Expect overlap](#expect-overlap)
- [The exclusion trade-off](#the-exclusion-trade-off)
- [What it contributes on Meta](#what-it-contributes-on-meta)
- [Choosing the send set](#choosing-the-send-set)
- [Contract details](#contract-details)

## Where it sits in the waterfall

It is layer 2: LimaData per row, then ContactOut hashed identifiers over the LimaData misses, then Aviato, then ContactOut phones. Two properties make that work:

- **The hashes are unattributed.** You send up to 100 LinkedIn URLs and get back a pool of hashes plus a `matches_found` count. Nothing maps a hash to a person, so the hashes go into the audience-level pool and are uploaded alongside the per-row identifiers, never into a row's `email_sha256` cell.
- **The misses are attributed.** The response's `unmatched` list names every profile that got no hash. Send exactly those to Aviato and then ContactOut phones, and every profile ContactOut covered is skipped by the later layers.

Two cases have no usable `unmatched` list. A batch where nothing matched comes back as HTTP 404 `No hashed emails found`: every profile in it missed, so all of them go on. A partial `matches_found` without `unmatched` cannot say who missed: forward none of that batch and count those rows as missing. Re-sending to find out does not work: ContactOut bills per matched profile on every call, and the 5-profile floor means even the smallest legal batch cannot isolate one person.

## What it costs

Look the price up before quoting it. Rates change, and a number written here will be wrong eventually:

```bash
deepline describe contactout_get_hashed_email_identifiers
```

What does not change is the billing shape, and it is what makes cost comparisons across these providers misleading:

| Billed on              | Providers                                      | Consequence                                                                                  |
| ---------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Each matched profile   | ContactOut hashed identifiers                  | Misses in a batch cost nothing, so the effective cost per row sent falls as match rate falls |
| Each call, hit or miss | The per-row hash providers LimaData and Aviato | Every row costs the same whether or not it returns a hash                                    |

So a per-row price comparison flatters ContactOut on a low-match list and penalises it on a high-match one. To compare like for like, divide each provider's price by the hit rate it gets on the rows that actually reach it. That comparison is what puts ContactOut second: on the LimaData remainder it is free on every miss, and its `unmatched` list hands the rest to Aviato at no extra cost.

When quoting cost to a user, quote per matched profile and say so. At the roughly 75% match rate measured on a real B2B list, a 100-profile batch bills about 75 profiles, so the per-row figure is around three quarters of the per-match price. Presenting that lower number as the price understates the bill.

## Expect overlap

In one production audience run, ContactOut returned 1,691 unique hashes. 979 were already in the pool from other providers and 712 were net-new, so roughly 58% of that spend bought hashes the audience already had. That run sent ContactOut the full list after the other providers; sending only the LimaData misses, as the waterfall does, is what avoids most of that overlap.

## The exclusion trade-off

Excluding rows that already carry a hash is the only pre-call saving. On pool size it costs nothing, because the hashes it drops were already in the pool. It is not free in every mode though.

Roughly a quarter to a third of what ContactOut returns is a second or third address for a person it already matched. Measured on two independent samples: 228 matched profiles returned 313 hashes (27% extra), and a separate 100-profile batch returned 111 hashes for 84 matched profiles (24% extra). Excluding a row because it holds an Aviato or LimaData hash forfeits any different address ContactOut would have found for that same person.

| Mode             | Send already-hashed rows? | Why                                                                                                     |
| ---------------- | ------------------------- | ------------------------------------------------------------------------------------------------------- |
| `cost_effective` | No                        | A second address for an already-covered person is the least valuable hash available                     |
| `max_coverage`   | Yes                       | More addresses per person means more chances a platform matches them, and the spend is already approved |

The hash-pool play defaults to excluding and takes `includeRowsWithExistingHash` for the max-coverage case.

Read the coverage columns the other layers actually write. The hash providers here populate named per-provider columns such as `aviato_hash` and `limadata_hash`. A check that only reads `email_sha256` finds nothing on a real workflow CSV and sends every already-covered row while reporting that it excluded them.

## What it contributes on Meta

From the same production run, two audiences differing only by ContactOut's contribution:

| Audience                 | Rows   | Matched     | Match rate |
| ------------------------ | ------ | ----------- | ---------- |
| Baseline only            | 9,670  | 2,800-3,300 | 31.5%      |
| Baseline plus ContactOut | 10,382 | 3,000-3,600 | 31.8%      |

The 712 rows it added brought roughly 250 matched people, an incremental match rate near 35% against an audience averaging 31.5%. The rows it contributes match better than the list as a whole.

Note that the overall percentage moved only 31.5% to 31.8% while 250 more real people became reachable. Judge this on matched people, not the ratio.

## Choosing the send set

Decide on inputs known before the call:

| Situation                                      | Do                                                                                |
| ---------------------------------------------- | --------------------------------------------------------------------------------- |
| Default waterfall                              | Send the LimaData misses that have a verified LinkedIn URL. Lowest overlap.       |
| Most rows already carry a hash, `max_coverage` | A second pass over them buys extra addresses, within the budget cap.              |
| Few rows have a verified LinkedIn URL          | Skip it, or run LinkedIn repair first. A LinkedIn URL is the only accepted input. |
| Fewer than 5 rows left after LimaData          | Skip it; those rows go straight to Aviato.                                        |

## Contract details

- Batch of 5 to 100 unique LinkedIn URLs. Fewer than 5 is rejected with HTTP 400.
- A chunk where nothing matches returns HTTP 404 `No hashed emails found`. That is a normal empty result, not a failure, and it is not billed. Keep processing the other chunks.
- Billing reads `matches_found`, never the length of `matches.emails`. One matched profile can return several hashes, so the hash list overstates the charge.
- `unmatched` lists the profiles that got no hash. Compare on the profile slug, not the whole URL: ContactOut may echo a different host or trailing slash than you sent.
- Merge results into the audience-level hash pool, never into per-row `email_sha256` cells.
- Report contribution as matched profiles (sent minus `unmatched`, which agrees with `matches_found`) plus net-new hashes added to the pool.
