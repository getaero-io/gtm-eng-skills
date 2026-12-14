/** @mermaid
 * flowchart TD
 *   dataset["Read dataset"] --> limaStage["Build audience rows"] --> fallbackStage["Build audience fallback rows"] --> result["Return enrich audience waterfall result"]
 */
import { definePlay } from 'deepline';
import { normalizeEmail, normalizeSha256 } from './shared/audience-hash';
import {
  chunkContactOutProfiles,
  isProviderAttemptError,
  linkedinProfileKey,
  readContactOutBatch,
  readPersonalEmailHashes,
  readPhoneHashes,
  readProviderHashes,
} from './shared/provider-responses';

/**
 * Identifier waterfall for paid-ads audiences, cheapest layer first.
 *
 * The rule that makes this a waterfall rather than a fan-out: each layer runs
 * only on rows every earlier layer missed. Skipping that rule is expensive in a
 * way that looks fine in the logs, because every call still returns 200.
 *
 * For a row with a LinkedIn URL:
 * 1. LimaData `limadata_find_audience_identifiers`, per row.
 * 2. ContactOut `contactout_get_hashed_email_identifiers`, in batches of
 *    5-100 over LimaData misses. The hashes are an unattributed pool, but the
 *    `unmatched` list says exactly which profiles missed, so only those go on.
 * 3. Aviato `aviato_pull_email_hash`, per row. Billed per request, hit or miss.
 * 4. ContactOut `contactout_linkedin_contact_info`, phones only
 *    (`email_type: 'none'`), per row. Billed only when a phone comes back.
 *    Phones are hashed per platform: Google `+digits`, Meta bare digits.
 *    LinkedIn audiences match emails only, so a phone-only row reaches Google
 *    and Meta but not LinkedIn.
 * 5. Optional: LeadMagic raw personal email, for rows every layer above missed.
 *
 * A row with only a work email still gets the layers that take an email
 * (LimaData and Aviato). The ContactOut layers and LeadMagic need a LinkedIn
 * URL, so they skip it.
 *
 * For a LinkedIn-URL list that should go straight to an audience, the
 * maintained prebuilt `prebuilt/linkedin-to-ads-audience` runs this same order
 * and uploads. Use this template when the rows need custom handling.
 */

type SourceRow = {
  external_id?: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  company_domain?: string;
  work_email?: string;
  person_linkedin_url?: string;
  linkedin_url?: string;
  // Any hash an earlier layer already wrote. These are the column names the
  // other plays in this skill read and write.
  email_sha256?: string;
  personal_email_sha256?: string;
  hashed_personal_email_sha256?: string;
  personal_email_hashes_sha256?: string;
  email_hashes_sha256?: string;
  aviato_hash?: string;
  limadata_hash?: string;
};

type HashSource =
  | 'source_csv'
  | 'limadata'
  | 'contactout_pool'
  | 'aviato'
  | 'contactout_phone'
  | 'leadmagic_personal_email';

type EnrichedRow = SourceRow & {
  /** First per-row email hash, for lineage. Every hash bought goes in the pool. */
  personal_hash: string | null;
  phone_google: string | null;
  phone_meta: string | null;
  /** The layer that covered this row, or null while it is still missing. */
  hash_source: HashSource | null;
  /** Known missed by every layer through ContactOut hashes, so the per-row fallback layers may try it. */
  needs_fallback: boolean;
};

/**
 * Any personal hash this row already carries, from any earlier layer.
 *
 * This list has to match what the sibling plays write, or a covered row reads
 * as uncovered and gets sent through paid providers a second time. See
 * firstHash in build-hash-only-audience.play.ts.
 */
function existingHash(row: SourceRow): string | null {
  for (const candidate of [
    row.email_sha256,
    row.personal_email_sha256,
    row.hashed_personal_email_sha256,
    row.aviato_hash,
    row.limadata_hash,
    row.personal_email_hashes_sha256,
    row.email_hashes_sha256,
  ]) {
    const hash = normalizeSha256(candidate);
    if (hash) return hash;
  }
  return null;
}

/**
 * Validate on the parsed hostname, not a substring.
 *
 * A substring check accepts `https://evil.example/linkedin.com/in/person`.
 * LimaData and ContactOut would reject that later, but LeadMagic's schema only
 * requires a string, so a malformed row becomes a paid miss.
 */
function readLinkedInUrl(row: SourceRow): string | null {
  const value = row.person_linkedin_url ?? row.linkedin_url;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(
      trimmed.startsWith('http') ? trimmed : `https://${trimmed}`,
    );
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'linkedin.com' && !host.endsWith('.linkedin.com')) return null;
  if (!/^\/(in|pub)\/[^/]+/i.test(parsed.pathname)) return null;
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
}

/** The plain row, without the tool envelopes a dataset stage adds. */
function plainRow(row: EnrichedRow): EnrichedRow {
  const copy = { ...row } as EnrichedRow & Record<string, unknown>;
  for (const key of Object.keys(copy)) {
    if (key.endsWith('_result')) delete copy[key];
  }
  return copy;
}

export default definePlay(
  'ads-audience-enrich-waterfall',
  async (
    ctx,
    input: {
      file: string;
      /** Run the Aviato layer. On by default; Aviato bills every request, hit or miss. */
      includeAviato?: boolean;
      /** Buy raw personal emails for rows every identifier layer missed. Costs more per row. */
      includeRawEmailFallback?: boolean;
    },
  ) => {
    // @mermaid-node dataset type:"dataset" in:"input.file" out:"dataset"
    const dataset = await ctx.csv<SourceRow>(input.file);
    const sourceRows = await dataset.materialize();

    const pool = new Set<string>();
    const phonePoolGoogle = new Set<string>();
    const phonePoolMeta = new Set<string>();

    let rows: EnrichedRow[] = sourceRows.map((row) => {
      const hash = existingHash(row);
      if (hash) pool.add(hash);
      return {
        ...row,
        personal_hash: hash,
        phone_google: null,
        phone_meta: null,
        hash_source: hash ? 'source_csv' : null,
        needs_fallback: false,
      };
    });

    // --- Layer 1: LimaData, per row -----------------------------------------
    // Each layer is a dataset column with runIf, so the runtime maps rows in
    // parallel, and runIf is what makes this a waterfall: a covered row is
    // skipped without a provider call.
    // @mermaid-node limaStage type:"dataset" in:"rows,row,row.hash_source,row.work_email" out:"limaStage"
    const limaStage = await ctx
      .dataset('audience_rows', rows)
      .withColumn('limadata_result', {
        // LimaData accepts linkedin_url and work_email only.
        runIf: (row) =>
          !row.hash_source &&
          Boolean(readLinkedInUrl(row) || normalizeEmail(row.work_email)),
        run: ({ row, ctx: rowCtx }) => {
          const linkedinUrl = readLinkedInUrl(row);
          const workEmail = normalizeEmail(row.work_email);
          return rowCtx.tools.execute({
            staleAfterSeconds: 0,
            id: 'limadata_hash',
            tool: 'limadata_find_audience_identifiers',
            input: {
              ...(linkedinUrl ? { linkedin_url: linkedinUrl } : {}),
              ...(workEmail ? { work_email: workEmail } : {}),
            } as never,
            description: 'Find hashed personal emails for one contact',
          });
        },
      })
      .run({ description: 'LimaData hashed personal emails, per row' });

    const limaRows = (await limaStage.materialize()) as unknown as Array<
      EnrichedRow & { limadata_result?: unknown }
    >;
    let limaAttempted = 0;
    let limaHits = 0;
    rows = limaRows.map((row) => {
      const next = plainRow(row);
      if (row.limadata_result === null || row.limadata_result === undefined) {
        return next;
      }
      limaAttempted += 1;
      const hashes = readProviderHashes(row.limadata_result);
      for (const hash of hashes) pool.add(hash);
      if (hashes.length > 0) {
        limaHits += 1;
        next.personal_hash = hashes[0];
        next.hash_source = 'limadata';
      }
      return next;
    });

    // --- Layer 2: ContactOut hashed identifiers, batches of 5-100 -----------
    const profiles: string[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      const url = readLinkedInUrl(row);
      const key = linkedinProfileKey(url);
      if (row.hash_source || !url || !key || seen.has(key)) continue;
      seen.add(key);
      profiles.push(url);
    }

    const chunks = chunkContactOutProfiles(profiles);
    const contactOutSent = chunks.length > 0 ? profiles.length : 0;
    // Below the 5-profile floor nothing is sent, so every profile is a known
    // miss and goes on to the per-row layers.
    const missedKeys = new Set<string>(
      chunks.length === 0
        ? profiles.map((url) => linkedinProfileKey(url) ?? '')
        : [],
    );
    const unattributedKeys = new Set<string>();
    const poolBeforeContactOut = new Set(pool);
    const contactOutHashes = new Set<string>();
    let contactOutMatched = 0;
    let contactOutBatchesFailed = 0;
    for (const chunk of chunks) {
      let result: unknown;
      try {
        result = await ctx.tools.execute({
          staleAfterSeconds: 0,
          id: 'contactout_hashes',
          tool: 'contactout_get_hashed_email_identifiers',
          input: { profiles: chunk } as never,
          description:
            'Hash a batch of LinkedIn profiles into email identifiers',
        });
      } catch (error: unknown) {
        // ContactOut rejects a whole batch over one profile it dislikes (seen
        // live: "The profiles.10 must be a valid LinkedIn profile URL"). That is
        // the provider's failure on this batch, so every profile in it is a
        // known miss and goes on to the per-row layers. Anything not attributed
        // to the provider stays loud.
        if (!isProviderAttemptError(error)) throw error;
        contactOutBatchesFailed += 1;
        for (const url of chunk) missedKeys.add(linkedinProfileKey(url)!);
        continue;
      }
      const batch = readContactOutBatch(chunk, result);
      for (const hash of batch.hashes) contactOutHashes.add(hash);
      contactOutMatched += batch.matchesFound;
      const missed = batch.missed;
      if (missed === null) {
        for (const url of chunk) unattributedKeys.add(linkedinProfileKey(url)!);
      } else {
        for (const url of missed) missedKeys.add(linkedinProfileKey(url)!);
      }
    }
    for (const hash of contactOutHashes) pool.add(hash);

    for (const row of rows) {
      if (row.hash_source) continue;
      const key = linkedinProfileKey(readLinkedInUrl(row));
      if (key) {
        if (missedKeys.has(key)) row.needs_fallback = true;
        // A partial batch without `unmatched` cannot say who missed. Those rows
        // are neither forwarded nor counted as covered.
        else if (!unattributedKeys.has(key))
          row.hash_source = 'contactout_pool';
      } else if (!key && normalizeEmail(row.work_email)) {
        // No LinkedIn URL: the ContactOut layers cannot take it, but Aviato can.
        row.needs_fallback = true;
      }
    }

    // --- Layers 3-5: Aviato, ContactOut phones, LeadMagic, per row ----------
    // @mermaid-node fallbackStage type:"dataset" in:"rows,row,input.includeAviato,row.needs_fallback,row.work_email,input.includeRawEmailFallback" out:"fallbackStage"
    const fallbackStage = await ctx
      .dataset('audience_fallback_rows', rows)
      .withColumn('aviato_result', {
        // Aviato takes identifier fields only and is additionalProperties:false,
        // so name and domain cannot be sent. Seed with a LinkedIn URL or an email.
        runIf: (row) =>
          input.includeAviato !== false &&
          row.needs_fallback &&
          Boolean(readLinkedInUrl(row) || normalizeEmail(row.work_email)),
        run: ({ row, ctx: rowCtx }) => {
          const linkedinUrl = readLinkedInUrl(row);
          const workEmail = normalizeEmail(row.work_email);
          return rowCtx.tools.execute({
            staleAfterSeconds: 0,
            id: 'aviato_hash',
            tool: 'aviato_pull_email_hash',
            input: (linkedinUrl
              ? { linkedinURL: linkedinUrl }
              : { email: workEmail }) as never,
            description: 'Pull a hashed personal email for one contact',
          });
        },
      })
      .withColumn('contactout_phone_result', {
        runIf: (row) =>
          row.needs_fallback &&
          Boolean(readLinkedInUrl(row)) &&
          readProviderHashes((row as Record<string, unknown>).aviato_result)
            .length === 0,
        run: ({ row, ctx: rowCtx }) =>
          rowCtx.tools.execute({
            staleAfterSeconds: 0,
            id: 'contactout_phone',
            tool: 'contactout_linkedin_contact_info',
            // Phones only: 'none' returns no email and spends no email credit,
            // so only a returned phone bills.
            input: {
              profile: readLinkedInUrl(row),
              email_type: 'none',
              include_phone: true,
            } as never,
            description: 'Find phones for one LinkedIn profile',
          }),
      })
      .withColumn('leadmagic_result', {
        // The dearest layer, so it is opt-in and only sees rows every layer
        // above missed. LeadMagic takes exactly one required field, profile_url.
        runIf: (row) => {
          const record = row as Record<string, unknown>;
          return (
            Boolean(input.includeRawEmailFallback) &&
            row.needs_fallback &&
            Boolean(readLinkedInUrl(row)) &&
            readProviderHashes(record.aviato_result).length === 0 &&
            readPhoneHashes(record.contactout_phone_result).length === 0
          );
        },
        run: ({ row, ctx: rowCtx }) =>
          rowCtx.tools.execute({
            staleAfterSeconds: 0,
            id: 'leadmagic_personal_email',
            tool: 'leadmagic_personal_email_finder',
            input: { profile_url: readLinkedInUrl(row) } as never,
            description: 'Find a raw personal email for one contact',
          }),
      })
      .run({ description: 'Per-row fallback layers for rows still missing' });

    const fallbackRows =
      (await fallbackStage.materialize()) as unknown as Array<
        EnrichedRow & Record<string, unknown>
      >;
    const counts = {
      aviato: { attempted: 0, hits: 0 },
      contactout_phone: { attempted: 0, hits: 0 },
      leadmagic_personal_email: { attempted: 0, hits: 0 },
    };
    rows = fallbackRows.map((row) => {
      const next = plainRow(row);
      const attempted = (value: unknown) =>
        value !== null && value !== undefined;
      if (attempted(row.aviato_result)) counts.aviato.attempted += 1;
      if (attempted(row.contactout_phone_result)) {
        counts.contactout_phone.attempted += 1;
      }
      if (attempted(row.leadmagic_result)) {
        counts.leadmagic_personal_email.attempted += 1;
      }

      const aviato = readProviderHashes(row.aviato_result);
      const phones = readPhoneHashes(row.contactout_phone_result);
      // Raw personal emails are hashed here once and never returned.
      const leadmagic = readPersonalEmailHashes(row.leadmagic_result);
      for (const hash of [...aviato, ...leadmagic]) pool.add(hash);
      for (const phone of phones) {
        phonePoolGoogle.add(phone.google);
        phonePoolMeta.add(phone.meta);
      }

      if (aviato.length > 0) {
        counts.aviato.hits += 1;
        next.personal_hash = aviato[0];
        next.hash_source = 'aviato';
      } else if (phones.length > 0) {
        counts.contactout_phone.hits += 1;
        next.phone_google = phones[0].google;
        next.phone_meta = phones[0].meta;
        next.hash_source = 'contactout_phone';
      } else if (leadmagic.length > 0) {
        counts.leadmagic_personal_email.hits += 1;
        next.personal_hash = leadmagic[0];
        next.hash_source = 'leadmagic_personal_email';
      }
      return next;
    });

    const contactOutNetNew = [...contactOutHashes].filter(
      (hash) => !poolBeforeContactOut.has(hash),
    );
    const rowsWithHash = rows.filter((row) => row.personal_hash).length;
    const rowsCovered = rows.filter((row) => row.hash_source).length;
    const layer = (name: string, attempted: number, hits: number) => ({
      layer: name,
      attempted,
      hits,
      skipped_already_covered: rows.length - attempted,
    });

    // @mermaid-node result in:"rows.length,rowsWithHash,rowsCovered,layer,limaAttempted,limaHits,contactOutSent,contactOutMatched,counts.aviato.attempted,counts.aviato.hits,counts.contactout_phone.attempted,counts.contactout_phone.hits,counts.leadmagic_personal_email.attempted,counts.leadmagic_personal_email.hits,contactOutHashes.size,contactOutNetNew.length,missedKeys.size,unattributedKeys.size,contactOutBatchesFailed,pool.size,rows.map,row,row.external_id,row.company_domain,row.personal_hash,row.phone_google,row.phone_meta,row.hash_source,pool,phonePoolGoogle,phonePoolMeta" out:"$output"
    return {
      source_rows: rows.length,
      rows_with_hash: rowsWithHash,
      rows_covered: rowsCovered,
      rows_still_missing: rows.length - rowsCovered,
      layers: [
        layer('limadata', limaAttempted, limaHits),
        layer('contactout_hashes', contactOutSent, contactOutMatched),
        layer('aviato', counts.aviato.attempted, counts.aviato.hits),
        layer(
          'contactout_phone',
          counts.contactout_phone.attempted,
          counts.contactout_phone.hits,
        ),
        layer(
          'leadmagic_personal_email',
          counts.leadmagic_personal_email.attempted,
          counts.leadmagic_personal_email.hits,
        ),
      ],
      contactout: {
        profiles_sent: contactOutSent,
        matched_profiles: contactOutMatched,
        // Billing reads matched_profiles. hashes_returned is larger whenever a
        // profile resolves to more than one address.
        hashes_returned: contactOutHashes.size,
        net_new_hashes: contactOutNetNew.length,
        profiles_forwarded: missedKeys.size,
        profiles_unattributed: unattributedKeys.size,
        batches_failed: contactOutBatchesFailed,
      },
      audience_hash_pool_size: pool.size,
      // Slim, hash-only rows. The dataset carries a full tool envelope per
      // provider per row, and the LeadMagic and ContactOut envelopes hold raw
      // personal data this play otherwise only ever hashes. Returning those rows
      // verbatim would leak it into the play output and could also cross the
      // output-size ceiling on a few thousand rows.
      enriched_rows: rows.map((row) => ({
        external_id: row.external_id ?? null,
        company_domain: row.company_domain ?? null,
        person_linkedin_url: readLinkedInUrl(row),
        personal_hash: row.personal_hash,
        phone_google: row.phone_google,
        phone_meta: row.phone_meta,
        hash_source: row.hash_source,
      })),
      // Every email hash bought, including ContactOut's unattributed pool.
      audience_hash_pool: [...pool],
      // Phone hashes per platform; one digest cannot serve both.
      audience_phone_pool_google: [...phonePoolGoogle],
      audience_phone_pool_meta: [...phonePoolMeta],
    };
  },
  {
    compatibility: { authoringContract: 'explicit-freshness' },
    description:
      'Enrich a contact list for paid ads audiences, cheapest layer first, each layer only on rows every earlier layer missed: LimaData hashes, ContactOut hashed identifiers in batches, Aviato hashes, then ContactOut phones.',
  },
);
