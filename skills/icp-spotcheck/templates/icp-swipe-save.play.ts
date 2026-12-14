/** @mermaid icp-swipe-save
flowchart TD
  %% @input show:"reviewer"
  clean[Check each swipe is complete] --> save[Save the swipes as ICP labels]
  save --> done[Report how many were saved]
*/
import { definePlay } from 'deepline';

// Saves Tinder-style swipes from the ICP swipe deck into storage.icp_labels.
// Your qualifier reads the latest labels as examples (see the icp-spotcheck skill), and the deck reports
// how often the judge agreed with you. One label per person: a later swipe replaces an earlier one.

type Swipe = {
  person_key: string;
  signal_key?: string;
  person_name?: string;
  headline?: string;
  evidence_text?: string;
  signal_type?: string;
  model_probability?: number;
  title?: string;
  company?: string;
  what_they_do?: string;
  business_type?: string;
  funding?: string;
  seniority?: string;
  company_size?: string;
  reason?: string; // why, in the reviewer's own words (always asked for a not-fit)
  verdict: 'fit' | 'not_fit';
};
type Input = { swipes?: Swipe[] | string; remove?: string[]; reviewer?: string }; // remove: person_keys to un-label (undo)

const lit = (v: unknown): string =>
  v === null || v === undefined || v === '' ? 'null' : typeof v === 'number' ? (Number.isFinite(v) ? String(v) : 'null') : `'${String(v).replace(/'/g, "''")}'`;

export default definePlay(
  'icp-swipe-save',
  async (ctx, input: Input) => {
    const parsed: Swipe[] = typeof input?.swipes === 'string' ? JSON.parse(input.swipes) : (input?.swipes ?? []);
    const remove = (input?.remove ?? []).filter((k) => typeof k === 'string' && k.length > 0);
    const reviewer = input?.reviewer ?? 'unknown';

    // @mermaid-node clean in:"parsed" out:"valid"
    // One label per person: the same person can appear on several cards (one per signal); the last swipe wins.
    const valid = [
      ...new Map(
        parsed.filter((s) => s && s.person_key && (s.verdict === 'fit' || s.verdict === 'not_fit')).map((s) => [s.person_key, s] as const),
      ).values(),
    ];

    // @mermaid-node save in:"valid" out:"saved"
    const saved = await (async () => {
      await ctx.customerDb.query(
        `create table if not exists storage.icp_labels (
           person_key text primary key, signal_key text, person_name text, headline text, evidence_text text,
           signal_type text, model_probability numeric, verdict text not null check (verdict in ('fit', 'not_fit')),
           reviewer text, labeled_at timestamptz not null default now())`,
        { id: 'ddl' },
      );
      await ctx.customerDb.query(
        `alter table storage.icp_labels add column if not exists reason text, add column if not exists title text,
           add column if not exists company text, add column if not exists what_they_do text,
           add column if not exists business_type text, add column if not exists funding text,
           add column if not exists seniority text, add column if not exists company_size text`,
        { id: 'ddl-columns' },
      );
      if (remove.length) {
        await ctx.customerDb.query(`delete from storage.icp_labels where person_key in (${remove.map(lit).join(', ')})`, { id: 'remove-labels' });
      }
      if (valid.length === 0) return 0;
      const values = valid
        .map((s) => `(${lit(s.person_key)}, ${lit(s.signal_key)}, ${lit(s.person_name)}, ${lit(s.headline)}, ${lit((s.evidence_text ?? '').slice(0, 600))},
          ${lit(s.signal_type)}, ${lit(s.model_probability)}, ${lit(s.verdict)}, ${lit(reviewer)}, now(),
          ${lit(s.reason)}, ${lit(s.title)}, ${lit(s.company)}, ${lit(s.what_they_do)},
          ${lit(s.business_type)}, ${lit(s.funding)}, ${lit(s.seniority)}, ${lit(s.company_size)})`)
        .join(',\n');
      const rows = await ctx.customerDb.query(
        `with ins as (insert into storage.icp_labels
           (person_key, signal_key, person_name, headline, evidence_text, signal_type, model_probability, verdict, reviewer, labeled_at,
            reason, title, company, what_they_do, business_type, funding, seniority, company_size)
           values ${values}
           on conflict (person_key) do update set verdict = excluded.verdict, reviewer = excluded.reviewer, labeled_at = excluded.labeled_at,
             signal_key = excluded.signal_key, model_probability = excluded.model_probability,
             reason = excluded.reason, title = excluded.title, company = excluded.company, what_they_do = excluded.what_they_do,
             person_name = excluded.person_name, headline = excluded.headline, signal_type = excluded.signal_type,
             business_type = excluded.business_type, funding = excluded.funding, seniority = excluded.seniority,
             company_size = excluded.company_size
           returning 1) select count(*)::int as n from ins`,
        { id: 'save-labels' },
      );
      return Number(rows[0]?.n ?? 0);
    })();

    // Unsure swipes are skipped on purpose: they never train the filter.
    const fit = valid.filter((s) => s.verdict === 'fit').length;
    const agreed = valid.filter((s) => typeof s.model_probability === 'number' && (s.model_probability >= 0.7) === (s.verdict === 'fit')).length;

    // @mermaid-node done in:"saved" out:"$output" show:"status,saved,fit,notFit,modelAgreed"
    return {
      status: `Saved ${saved} swipes${remove.length ? `, removed ${remove.length}` : ''}`,
      removed: remove.length,
      saved,
      fit,
      notFit: valid.length - fit,
      modelAgreed: valid.length ? `${Math.round((agreed / valid.length) * 100)}%` : 'n/a',
      skipped: parsed.length - valid.length,
    };
  },
  {
    description: 'Save ICP spot check swipes (good fit / bad fit, with reasons) into storage.icp_labels so the qualifier learns from them; remove labels on undo.',
    billing: { maxCreditsPerRun: 1 },
  },
);
