/** @mermaid
 * flowchart TD
 *   dataset["Read dataset"] --> result["Return build contactout hash pool result"]
 */
import { definePlay } from 'deepline';
import { normalizeSha256 } from './shared/audience-hash';
import {
  CONTACTOUT_MIN_BATCH,
  chunkContactOutProfiles,
  readContactOutBatch,
} from './shared/provider-responses';

/**
 * ContactOut's hashed identifiers endpoint returns an unattributed pool of
 * email hashes for a batch of LinkedIn URLs. It does not say which hash belongs
 * to which profile, so the output is an audience-level hash pool rather than
 * per-row enrichment. Its `unmatched` list does say which profiles missed, so
 * this play returns those as `missed_profiles` for the per-row layers after it
 * (Aviato, then ContactOut phones).
 *
 * Contract details that drive this play:
 * - 5-100 unique LinkedIn URLs per call; fewer than 5 is rejected with HTTP 400
 * - one matched profile can return several hashes, so the hash count overstates
 *   matches; `matches_found` is the exact matched-profile count
 * - a chunk where nothing matches returns HTTP 404 "No hashed emails found",
 *   which is a normal empty result rather than a failure
 */

type SourceRow = {
  linkedin_url?: string;
  person_linkedin_url?: string;
  // Any column an earlier hash layer may have written. aviato_hash and
  // limadata_hash are the names the other plays in this skill use.
  existing_hash?: string;
  email_sha256?: string;
  personal_email_sha256?: string;
  hashed_personal_email_sha256?: string;
  aviato_hash?: string;
  limadata_hash?: string;
};

type ChunkResult = {
  chunk_index: number;
  profiles_sent: number;
  matches_found: number;
  hashes_returned: number;
  /** Null when a partial match came back without an `unmatched` list. */
  missed_profiles: number | null;
  status: 'matched' | 'no_match';
};

function readLinkedInUrl(row: SourceRow): string | null {
  const raw = row.person_linkedin_url ?? row.linkedin_url;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\/+$/, '').split('?')[0];
  if (!trimmed) return null;
  return /linkedin\.com\/(in|pub)\//i.test(trimmed) ? trimmed : null;
}

/**
 * Read any personal-email hash an earlier layer already wrote for this row.
 *
 * The column names matter. The hash providers in this skill write into named
 * per-provider columns (`aviato_hash`, `limadata_hash`), which is also what the
 * sibling build-hash-only and audit plays read. A filter that only checked
 * `existing_hash`/`email_sha256` would find nothing on a real CSV from this
 * workflow and would silently send every already-covered row to ContactOut.
 */
function readExistingHash(row: SourceRow): string | null {
  const candidates: Array<unknown> = [
    row.existing_hash,
    row.email_sha256,
    row.personal_email_sha256,
    row.hashed_personal_email_sha256,
    row.aviato_hash,
    row.limadata_hash,
  ];
  for (const candidate of candidates) {
    const hash = normalizeSha256(candidate);
    if (hash) return hash;
  }
  return null;
}

export default definePlay(
  'ads-audience-contactout-hash-pool',
  async (
    ctx,
    input: {
      file: string;
      limit?: number;
      /**
       * Send every row with a LinkedIn URL, including rows that already carry a
       * hash from an earlier provider.
       *
       * Off by default, which suits a cost-effective pass: those rows often
       * resolve to hashes the pool already has, and ContactOut bills per
       * matched profile whether or not the hash is new.
       *
       * Turn it on for max-coverage runs. Roughly a third of what ContactOut
       * returns is a second or third address for a person it already matched
       * (measured live: 228 matched profiles returned 313 hashes). Excluding a
       * row because it has an Aviato or LimaData hash forfeits any different
       * address ContactOut would have found for that same person, and more
       * addresses per person means more chances a platform matches them.
       */
      includeRowsWithExistingHash?: boolean;
    },
  ) => {
    // @mermaid-node dataset type:"dataset" in:"input.file" out:"dataset"
    const dataset = await ctx.csv<SourceRow>(input.file);
    const allRows = await dataset.materialize();

    const existingPool = new Set<string>();
    const profiles: string[] = [];
    const seenProfiles = new Set<string>();
    let skippedAlreadyHashed = 0;
    let skippedNoLinkedIn = 0;

    for (const row of allRows) {
      const existing = readExistingHash(row);
      if (existing) existingPool.add(existing);

      const url = readLinkedInUrl(row);
      if (!url) {
        skippedNoLinkedIn += 1;
        continue;
      }

      // The response is an unattributed pool, so coverage cannot be reconciled
      // per row after the call. Filtering the send set on what we already know
      // is the only saving available.
      if (existing && !input.includeRowsWithExistingHash) {
        skippedAlreadyHashed += 1;
        continue;
      }

      const key = url.toLowerCase();
      if (seenProfiles.has(key)) continue;
      seenProfiles.add(key);
      profiles.push(url);
    }

    const limited =
      typeof input.limit === 'number' && input.limit > 0
        ? profiles.slice(0, input.limit)
        : profiles;

    // Too few profiles to call ContactOut. This is a normal outcome, not a
    // failure: it usually means the earlier hash layers already covered the
    // list, which is the result you wanted. Throwing here would fail an
    // audience build for succeeding. Return an empty contribution and let the
    // caller see why.
    if (limited.length < CONTACTOUT_MIN_BATCH) {
      return {
        source_rows: allRows.length,
        unique_profiles_sent: 0,
        skipped_already_hashed: skippedAlreadyHashed,
        skipped_no_linkedin_url: skippedNoLinkedIn,
        excluded_rows_may_hold_additional_addresses: skippedAlreadyHashed > 0,
        chunks: 0,
        matched_profiles: 0,
        hashes_returned: 0,
        existing_pool_hashes: existingPool.size,
        net_new_hashes: 0,
        chunk_results: [],
        net_new_hash_pool: [],
        // Nothing was sent, so every eligible profile goes to the next layer.
        missed_profiles: limited,
        unattributed_profiles: 0,
        skipped_reason: `Only ${limited.length} eligible profiles after filtering, below the ${CONTACTOUT_MIN_BATCH}-profile minimum. Nothing was sent and nothing was billed.`,
      };
    }

    const chunks = chunkContactOutProfiles(limited);
    const chunkResults: ChunkResult[] = [];
    const contactoutHashes = new Set<string>();
    const missedProfiles: string[] = [];
    let unattributedProfiles = 0;
    let matchedProfiles = 0;

    for (const [index, chunk] of chunks.entries()) {
      const result = await ctx.tools.execute({
        staleAfterSeconds: 0,
        id: 'contactout_hashes',
        tool: 'contactout_get_hashed_email_identifiers',
        input: { profiles: chunk } as never,
        description: 'Hash a batch of LinkedIn profiles into email identifiers',
      });

      const { hashes, matchesFound, missed } = readContactOutBatch(
        chunk,
        result,
      );
      for (const hash of hashes) contactoutHashes.add(hash);
      matchedProfiles += matchesFound;
      if (missed) missedProfiles.push(...missed);
      else unattributedProfiles += chunk.length;

      chunkResults.push({
        chunk_index: index,
        profiles_sent: chunk.length,
        matches_found: matchesFound,
        hashes_returned: hashes.length,
        missed_profiles: missed ? missed.length : null,
        status: hashes.length > 0 ? 'matched' : 'no_match',
      });
    }

    const netNew = [...contactoutHashes].filter(
      (hash) => !existingPool.has(hash),
    );

    // @mermaid-node result in:"allRows.length,limited.length,skippedAlreadyHashed,skippedNoLinkedIn,chunkResults.length,matchedProfiles,contactoutHashes.size,existingPool.size,netNew.length,chunkResults,netNew,missedProfiles,unattributedProfiles" out:"$output"
    return {
      source_rows: allRows.length,
      unique_profiles_sent: limited.length,
      skipped_already_hashed: skippedAlreadyHashed,
      skipped_no_linkedin_url: skippedNoLinkedIn,
      // Those skipped rows may still have had a second personal address that
      // ContactOut would have found. Re-run with includeRowsWithExistingHash
      // when the goal is maximum coverage rather than lowest cost.
      excluded_rows_may_hold_additional_addresses: skippedAlreadyHashed > 0,
      chunks: chunkResults.length,
      matched_profiles: matchedProfiles,
      hashes_returned: contactoutHashes.size,
      existing_pool_hashes: existingPool.size,
      net_new_hashes: netNew.length,
      // matched_profiles is the billing signal. hashes_returned is larger
      // whenever a profile resolves to more than one hashed address, so it must
      // not be used to report cost.
      chunk_results: chunkResults,
      net_new_hash_pool: netNew,
      // From ContactOut's `unmatched` list: the profiles to send to the per-row
      // layers next (Aviato, then ContactOut phones). A partial match without
      // that list cannot say who missed; those profiles are only counted.
      missed_profiles: missedProfiles,
      unattributed_profiles: unattributedProfiles,
      skipped_reason: null,
    };
  },
  {
    compatibility: { authoringContract: 'explicit-freshness' },
    description:
      'Resolve LinkedIn URLs into a deduped ContactOut email hash pool for paid ads audiences, reporting net-new hashes and matched-profile cost.',
  },
);
