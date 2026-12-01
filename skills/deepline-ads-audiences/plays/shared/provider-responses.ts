import { emailHashes, normalizeSha256, phoneHashes } from './audience-hash';

/**
 * Readers for the provider responses the audience plays collect. A play row
 * holds one tool result per layer, or nothing when runIf skipped that layer.
 */

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

/** deepline.tools.execute returns a wrapper; the complete provider response sits under toolResponse.rawV2. */
export function providerData(result: unknown): Record<string, unknown> {
  const toolResponse = asRecord(asRecord(result).toolResponse);
  if (!Object.prototype.hasOwnProperty.call(toolResponse, 'rawV2')) {
    throw new Error(
      'Tool response has no rawV2; upgrade the SDK and rebundle this Play.',
    );
  }
  const response = asRecord(toolResponse.rawV2);
  return toolResponse.view === 'data' ? asRecord(response.data) : response;
}

/**
 * Every hash a provider returned, not just the first.
 *
 * Aviato returns `hashedEmails[]` and LimaData returns `hashed_emails[]`, one
 * entry per address it knows for that person. The call is already paid for, so
 * taking only the first discards coverage that costs nothing more to keep. A
 * person with several personal addresses gets several chances to match.
 */
export function readProviderHashes(result: unknown): string[] {
  // A layer that runIf skipped leaves its column empty: no call, no hashes.
  if (result === null || result === undefined) return [];
  const body = providerData(result);
  const data = asRecord(body.data ?? body);
  const found: string[] = [];
  const collectProviderHash = (value: unknown) => {
    const hash = normalizeSha256(value);
    if (hash && !found.includes(hash)) found.push(hash);
  };

  for (const candidate of [
    data.hashed_email,
    data.normalized_hash,
    data.hash,
    data.sha256,
    asRecord(data.matched_result).hash,
  ]) {
    collectProviderHash(candidate);
  }
  if (Array.isArray(data.hashedEmails)) {
    for (const entry of data.hashedEmails) collectProviderHash(entry);
  }
  if (Array.isArray(data.hashed_emails)) {
    for (const entry of data.hashed_emails) {
      const record = asRecord(entry);
      collectProviderHash(record.normalized_hash ?? record.hash ?? entry);
    }
  }
  return found;
}

/**
 * Pull a raw personal email and hash it once.
 *
 * Only fields explicitly typed as personal count. An untyped trailing email can
 * be a work address, and uploading one as a personal hash quietly pollutes the
 * audience with an identifier the platform already failed to match.
 */
export function readPersonalEmailHashes(result: unknown): string[] {
  if (result === null || result === undefined) return [];
  const body = providerData(result);
  const data = asRecord(body.data ?? body);
  const found: string[] = [];
  // Google matches the canonical Gmail form (dots and +tag removed), Meta the
  // literal form, so a raw Gmail address contributes both digests.
  const collectPersonalEmailHash = (value: unknown) => {
    for (const hash of emailHashes(value)) {
      if (!found.includes(hash)) found.push(hash);
    }
  };

  collectPersonalEmailHash(data.personal_email);
  collectPersonalEmailHash(data.first_personal_email);
  if (Array.isArray(data.personal_emails)) {
    for (const entry of data.personal_emails) collectPersonalEmailHash(entry);
  }
  return found;
}

/**
 * Lowercased LinkedIn profile slug, the key ContactOut's `unmatched` list is
 * compared on. ContactOut may echo a URL with a different host, scheme or
 * trailing slash than the one sent, so whole-URL equality would read a missed
 * profile as matched and drop it from every later layer.
 */
export function linkedinProfileKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = value
    .trim()
    .match(
      /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)?linkedin\.com\/(?:in|pub)\/([^/?#]+)/i,
    );
  return match?.[1] ? match[1].toLowerCase() : null;
}

/**
 * True when a tool call failed on the provider's side, such as ContactOut
 * rejecting a whole batch over one URL it dislikes. Only these are recorded as
 * misses; a Deepline-side failure (credits, auth, runtime) stays loud.
 */
export function isProviderAttemptError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error as { origin?: unknown }).origin === 'provider'
  );
}

export const CONTACTOUT_MAX_BATCH = 100;
export const CONTACTOUT_MIN_BATCH = 5;

/**
 * Split profiles into ContactOut batches of 5 to 100. ContactOut rejects a
 * call with fewer than 5 profiles, so a short tail chunk borrows from the one
 * before it. A total under 5 returns no chunks: nothing can be sent.
 */
export function chunkContactOutProfiles(profiles: string[]): string[][] {
  if (profiles.length < CONTACTOUT_MIN_BATCH) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < profiles.length; i += CONTACTOUT_MAX_BATCH) {
    chunks.push(profiles.slice(i, i + CONTACTOUT_MAX_BATCH));
  }
  const last = chunks[chunks.length - 1];
  if (chunks.length > 1 && last.length < CONTACTOUT_MIN_BATCH) {
    const previous = chunks[chunks.length - 2];
    const needed = CONTACTOUT_MIN_BATCH - last.length;
    chunks[chunks.length - 1] = [
      ...previous.splice(previous.length - needed, needed),
      ...last,
    ];
  }
  return chunks;
}

/**
 * One ContactOut hashed-identifier batch, read the way billing reads it.
 *
 * - `hashes` is an unattributed pool: nothing maps a hash to a profile.
 * - `matchesFound` is the billed matched-profile count. One profile can return
 *   several hashes, so the hash count overstates it.
 * - `missed` lists the profiles known to have no hash, from `unmatched`. A
 *   zero-match batch comes back as a 404 "No hashed emails found" with neither
 *   field, which means every profile missed. A partial `matches_found` with no
 *   `unmatched` list cannot say which profiles missed, so `missed` is null and
 *   none of that batch can be forwarded to a later layer.
 */
export function readContactOutBatch(
  chunk: string[],
  result: unknown,
): { hashes: string[]; matchesFound: number; missed: string[] | null } {
  const body = providerData(result);
  const emails = asRecord(body.matches).emails;
  const hashes = (Array.isArray(emails) ? emails : [])
    .map((value) => normalizeSha256(value))
    .filter((value): value is string => Boolean(value));
  const found = body.matches_found;
  const matchesFound =
    typeof found === 'number' && Number.isInteger(found) && found > 0
      ? found
      : 0;

  if (Array.isArray(body.unmatched)) {
    const unmatched = new Set(
      body.unmatched
        .map((value) => linkedinProfileKey(value))
        .filter((value): value is string => Boolean(value)),
    );
    return {
      hashes,
      matchesFound,
      missed: chunk.filter((url) =>
        unmatched.has(linkedinProfileKey(url) ?? ''),
      ),
    };
  }
  if (typeof found !== 'number') {
    if (hashes.length === 0) return { hashes, matchesFound: 0, missed: chunk };
    throw new Error(
      'ContactOut returned hashes without matches_found or unmatched; coverage cannot be reported.',
    );
  }
  if (matchesFound === 0) return { hashes, matchesFound, missed: chunk };
  if (matchesFound >= chunk.length) return { hashes, matchesFound, missed: [] };
  return { hashes, matchesFound, missed: null };
}

/**
 * Hash every phone a contact-info call returned, in both platform forms:
 * Google matches sha256('+' + digits), Meta sha256(digits). The call asks for
 * `email_type: 'none'`, so any email in the response is ignored: personal
 * emails are what the hashed-identifier layers already cover.
 */
export function readPhoneHashes(
  result: unknown,
): Array<{ google: string; meta: string }> {
  if (result === null || result === undefined) return [];
  const raw = providerData(result).phone;
  const found: Array<{ google: string; meta: string }> = [];
  for (const value of Array.isArray(raw) ? raw : [raw]) {
    const hashed = phoneHashes(value);
    if (hashed && !found.some((entry) => entry.meta === hashed.meta)) {
      found.push({ google: hashed.google, meta: hashed.meta });
    }
  }
  return found;
}
