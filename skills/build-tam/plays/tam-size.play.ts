/**
 * Size a TAM from a Build TAM plan, for $0.
 *
 * The plan's filters (each Include only or Exclude, applied top to bottom) compile to
 * one query over Deepline's free company database. It counts distinct companies per
 * funnel step, per segment (plus "Other"), the broad market before bad-fit
 * exclusions, and each category in the market and still in the TAM. Proposed
 * categories are counted but never applied: each one gets a "Proposed, not applied
 * yet" funnel row with would_remove (turn off with plan.show_proposed_in_funnel:
 * false). Optional: the field catalogue with real counts for the page's pickers, a
 * free second opinion from DiscoLike (only when plan.crosscheck.discolike.category
 * is set; recomputed on every run), and the budget block. tam_current is ready to
 * write to tam/current as-is.
 *
 * The compile logic is `tam-core.ts`, a port of `scripts/tam.py` checked by
 * the parity test.
 */

/** @mermaid
 * flowchart TD
 *   plan["Check the plan, compile filters to SQL"] --> counts(["Free company DB · funnel and segments"])
 *   counts --> doc["Build tam/current, picker options if asked"]
 *   doc --> crosscheck(["DiscoLike count · free second opinion"])
 *   crosscheck --> out["Return funnel, segments, total, tam/current"]
 */
import { defineWorkflow } from 'deepline';
import {
  TOOL,
  PlanError,
  budgetDoc,
  categoryRule,
  categoryStatus,
  countsSql,
  crosscheckCategory,
  explain,
  page,
  validate,
  type Plan,
  type Row,
  type RunSql,
} from './tam-core';

type Input = {
  /** The plan (same JSON as scripts/examples/*.json). If absent, the whole input is read as the plan. */
  plan?: Plan;
  /** Run the free discolike_count second opinion (needs plan.crosscheck.discolike.category, else a note says it was skipped). */
  crosscheck?: boolean;
  /** tam/current.budget to carry over: a budget object, or the whole current tam/current. */
  budget?: Record<string, unknown>;
  /** Override or set budget.spent_usd / budget.threshold_usd (either one adds a budget block). */
  spent_usd?: number;
  threshold_usd?: number;
  /** Add the field catalogue (4 more free queries) to tam_current.fields. */
  catalog?: boolean;
  /** Return the generated SQL too (for debugging; the page never shows SQL). */
  include_sql?: boolean;
  [k: string]: unknown;
};

/** The count from discolike_count's scrubbed response (rawV2, or rawV2.data when view is 'data'). */
function discolikeCount(resp: {
  view?: string;
  rawV2?: unknown;
}): number | null {
  const v =
    resp?.view === 'data'
      ? (resp?.rawV2 as { data?: unknown })?.data
      : resp?.rawV2;
  const o = (v ?? {}) as { count?: unknown; data?: { count?: unknown } };
  const n = o.count ?? o.data?.count;
  return typeof n === 'number'
    ? n
    : n != null && !Number.isNaN(Number(n))
      ? Number(n)
      : null;
}

export default defineWorkflow(
  'tam-size',
  async (ctx, input: Input) => {
    const wrapped =
      input && typeof input.plan === 'object' && input.plan !== null;
    const plan = (wrapped ? input.plan : input) as Plan;
    const wantCrosscheck = wrapped && input.crosscheck === true;
    const wantCatalog = wrapped && input.catalog === true;
    // @mermaid-node plan in:"input" out:"valid"
    const valid = validate(plan);
    let spent = 0;
    const sqlLog: { label: string; sql: string }[] = [];

    const runSql: RunSql = async (
      sql: string,
      label: string,
    ): Promise<Row[]> => {
      sqlLog.push({ label, sql });
      const result = await ctx.tools.execute({
        staleAfterSeconds: 0,
        id: 'free_company_sql',
        tool: 'free_simple_company_search',
        input: { sql },
        description: `Free company database: ${label.replace(/_/g, ' ')}.`,
        retry: {
          maximumAttempts: 3,
          initialIntervalMs: 1_000,
          maximumIntervalMs: 4_000,
        },
      });
      // @mermaid-node counts in:"sql" out:"rows"
      const rows = (result.fields.rows.values ?? []) as Row[];
      const usd = Number(result.billing?.cost_usd ?? 0);
      spent += usd;
      if (usd > 0)
        throw new PlanError(
          `ABORTED: ${TOOL} was billed $${usd}; this play only makes free calls.`,
        );
      return rows;
    };

    let crosscheck: Record<string, unknown> | null = null;
    const askDiscolike = async (
      inputs: Record<string, unknown>,
      derived: string[],
    ): Promise<number | null> => {
      const result = await ctx.tools.execute({
        staleAfterSeconds: 0,
        id: 'discolike_count',
        tool: 'discolike_count',
        input: inputs,
        description: 'Free second-opinion company count from DiscoLike.',
        retry: {
          maximumAttempts: 3,
          initialIntervalMs: 1_000,
          maximumIntervalMs: 4_000,
        },
      });
      const usd = Number(result.billing?.cost_usd ?? 0);
      spent += usd;
      if (usd > 0)
        throw new PlanError(
          `ABORTED: discolike_count was billed $${usd}; it is expected to be free.`,
        );
      // @mermaid-node crosscheck in:"plan" out:"count"
      const count = discolikeCount(result.toolResponse);
      crosscheck = {
        source: 'discolike_count',
        inputs,
        derived_from_plan: derived,
        count,
      };
      return count;
    };
    const hasBudget =
      wrapped &&
      (input.budget != null ||
        input.spent_usd != null ||
        input.threshold_usd != null);
    const budget = hasBudget
      ? budgetDoc(
          input.budget ?? null,
          input.spent_usd ?? null,
          input.threshold_usd ?? null,
        )
      : null;

    // @mermaid-node doc in:"valid,plan" out:"built"
    const built = await page(plan, runSql, wantCatalog, new Date(), {
      crosscheck: wantCrosscheck ? askDiscolike : undefined,
      budget,
    });
    const { doc, counts } = built;
    if (crosscheck && counts.total) {
      const cc = crosscheck as Record<string, unknown>;
      cc.ours = counts.total;
      if (cc.count)
        cc.ratio = Math.round((Number(cc.count) / counts.total) * 1000) / 1000;
    }
    if (wantCrosscheck && !crosscheckCategory(plan))
      crosscheck = { skipped: true, note: doc.notes[0] };

    const proposed = (plan.categories || [])
      .filter((c) => categoryStatus(c) === 'proposed')
      .map((c) => ({
        id: c.id,
        text:
          `Proposed, not applied yet: Exclude ${c.label ?? c.id} (${categoryRule(c, true)})` +
          (c.ambiguity ? `. Unsure because: ${c.ambiguity}` : ''),
      }));

    // @mermaid-node out in:"built,crosscheck" out:"$output" show:"total,total_status"
    return {
      ...counts,
      explain: explain(plan),
      proposed,
      tam_current: doc,
      crosscheck,
      cost_usd: Math.round(spent * 1e6) / 1e6,
      ...(wrapped && input.include_sql
        ? {
            sql: sqlLog.length
              ? sqlLog
              : [{ label: 'counts', sql: countsSql(plan).sql }],
          }
        : {}),
    };
  },
  {
    description:
      'Size a TAM for $0: turns a Build TAM plan (Include only / Exclude filters, categories, segments) into one free company-database query and returns the funnel, segment counts, total, statuses and notes, ready for tam/current. Optional free DiscoLike second opinion.',
  },
);
