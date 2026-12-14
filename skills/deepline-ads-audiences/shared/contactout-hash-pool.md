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

To compare cost per matched profile, divide the estimated total bill by the number of matched profiles expected on the rows that reach that layer. For a tool billed per call, misses increase that figure. ContactOut charges for matches and returns the misses in `unmatched` for the next layer.

Quote the current Deepline price per matched profile. For example, a batch of 100 profiles with 75 matches bills for 75 profiles. Show the estimated total separately and state the match rate used for the estimate.

## Expect overlap

A returned hash may duplicate one already in the audience pool. Count the hashes that are net new after deduplication. Start with the LimaData misses to reduce spending on contacts that already have a usable identifier.

## The exclusion trade-off

Excluding rows that already carry a hash is the only pre-call saving. On pool size it costs nothing, because the hashes it drops were already in the pool. It is not free in every mode though.

ContactOut can return several hashes per profile. Excluding a row with an existing hash can also skip a different address that would improve match coverage. Use a bounded pilot to measure the trade-off for the selected audience.

| Mode             | Send already-hashed rows? | Why                                                                                                     |
| ---------------- | ------------------------- | ------------------------------------------------------------------------------------------------------- |
| `cost_effective` | No                        | A second address for an already-covered person is the least valuable hash available                     |
| `max_coverage`   | Yes                       | More addresses per person may improve match coverage. Confirm the added spend fits the user’s approved budget. |

The hash-pool play defaults to excluding and takes `includeRowsWithExistingHash` for the max-coverage case.

Read the coverage columns the other layers actually write. The hash providers here populate named per-provider columns such as `aviato_hash` and `limadata_hash`. A check that only reads `email_sha256` finds nothing on a real workflow CSV and sends every already-covered row while reporting that it excluded them.

## What it contributes on Meta

Compare baseline and enriched audiences using the platform’s reported match rates and audience sizes. Report the change in percentage points alongside the change in matched audience size. A small change in the overall rate can still make many additional people reachable. Label estimated counts as estimates.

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
