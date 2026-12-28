/**
 * Spot-check a Build TAM plan with real accounts, or pull a starter list.
 *
 * mode "examples" ($0, plus optional homepage reads): random accounts per segment
 * inside the final TAM, plus likely bad fits hunted on purpose. Category bad fits are
 * searched in the market BEFORE category exclusions, so the user sees what an
 * exclusion would remove; generic hunts (brokers, freelancers, misfiled), chains and
 * no-website rows are searched in the final TAM. Every flag carries its evidence and
 * a confidence: strong needs two independent signals, a lone name keyword is always
 * tentative. The play then composes a deck of about 25 cards, a quarter of them
 * flagged, interleaved.
 *
 * mode "starter" ($0, plus optional homepage reads): the first N companies of the
 * final TAM with a website, largest size band first, as a dataset (`--csv-out`).
 *
 * verify: true reads each account's homepage once with a cheap reader (contextdev by
 * default, about $0.001 a page) and re-grades flags from what the site says. It runs
 * without asking unless the run would pass the spend threshold ($10 by default), and
 * stops before any read that could pass it. `--max-usd` is Deepline's own hard stop.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- Reads untyped plan JSON, storage rows and the Play runtime context. */
/** @mermaid
 * flowchart TD
 *   plan["Check the plan, compile filters to SQL"] --> sample(["Free company DB · examples and bad fits"])
 *   sample --> deck["Compose the deck, or the starter rows"]
 *   deck --> read(["Homepage reader · when verify is on"])
 *   read --> regrade["Re-grade flags from the homepage"]
 *   regrade --> mode{"Which mode?"}
 *   mode -->|examples| out["Return the deck, flags and evidence"]
 *   mode -->|starter| rows[("Starter companies")]
 *   rows --> outs["Return the starter list"]
 */
import { defineWorkflow } from 'deepline';
import {
  DEFAULT_READER,
  PlanError,
  READERS,
  STARTER_COLUMNS,
  VERIFY_VERDICTS,
  BRAND_TOOL,
  applyJudge,
  badfits,
  flagQuestion,
  homepageSnippet,
  parkedReason,
  parseSummary,
  pickLogo,
  summaryInput,
  candidatesFail,
  checkInput,
  checkOrder,
  starterQuoteCore,
  checkFilters,
  rulesFilter,
  alreadyFound,
  searchStats,
  lit,
  fitsBudget,
  nextThreshold,
  checkResult,
  checkSkip,
  fetchFail,
  fetchText,
  pickCandidates,
  cleanPage,
  estimatedFilters,
  judgeInput,
  standingCategories,
  starterDraw,
  composeDeck,
  examples,
  pageText,
  starterRow,
  starterSql,
  validate,
  verifiableUrl,
  verifyAccount,
  type Plan,
  type Row,
  type RunSql,
} from './tam-core';

type Input = {
  /** The plan (same JSON as scripts/examples/*.json). */
  plan: Plan;
  /** "examples" (deck of example accounts and likely bad fits), "starter" (rows of the final TAM) or "starter_quote"
   * (what a starter list of 100 / 250 / 500 costs with estimated filters; free). */
  mode?: 'examples' | 'starter' | 'starter_quote';
  /** starter_quote: domains of fits confirmed in step 2 (they count first, at $0; default plan.confirmed_fits). */
  confirmed_fits?: string[];
  /** starter: how many companies (1..100000, default 100). */
  rows?: number;
  /** examples: random accounts per segment (default: enough to fill the deck, at least 5) and bad-fit candidates per source (default 3). */
  per?: number;
  badfits_per?: number;
  /** examples: cards in the deck (default 25). */
  deck_size?: number;
  /** Repeatable sampling. Default: a new sample per run. */
  seed?: string;
  /** Read homepages to confirm or downgrade flags (paid, about $0.001 a page). */
  verify?: boolean;
  reader?: 'contextdev' | 'deepseek' | 'exa';
  /** Second reader, used only when the first returns no readable text (not for dead or parked sites). Default deepseek ($0 when it finds nothing); "none" turns it off. */
  fallback_reader?: 'contextdev' | 'deepseek' | 'exa' | 'none';
  /** examples: which accounts to read: the deck (default) or every candidate and example. */
  verify_scope?: 'deck' | 'all';
  /**
   * Standing rules: every confirmed category with a `definition` (plus site_keywords) is checked against each homepage
   * read, so re-running later catches NEW competitors; the judge also checks each flag against the homepage.
   * "llm" (default: ai_evaluate, about $0.0001 an account; a 'match' below p=0.8 stays a 'maybe') or "keywords"
   * (free fallback: keyword evidence only).
   */
  judge?: 'keywords' | 'llm';
  /** The check specs (scripts/checks/*.json contents) for the plan's estimated filters, keyed by check_id. starter
   * checks each drawn account with them and keeps only passes; examples draw from the estimate's passed accounts. */
  checks?: Record<string, any>;
  /**
   * examples: add `logo_source` (the brand icon or light logo URL), `homepage_text` (about 600 chars) and, with
   * judge "llm", a one-line `summary` to each deck card (about $0.009 a card). The play can't convert images, so
   * `logo` stays null: run `tam.py examples --enrich` for 96px PNG data: URIs (the page blocks remote images).
   */
  enrich?: boolean;
  /** What this session already spent, and the threshold above which Claude asks (default $10). */
  spent_usd?: number;
  threshold_usd?: number;
};

/**
 * The provider's own error text. A failed call's message looks like
 * `tool X 422 attempt 1/1: {"error":"The URL's hostname does not exist. ..."}`; tam.py gets the inner text from the CLI.
 */
function providerMessage(e: unknown): string {
  const msg = (e instanceof Error ? e.message : String(e)).replace(
    /^deepline error: /,
    '',
  );
  const m = /"(?:error|message)"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(msg);
  if (m) {
    try {
      return (JSON.parse('"' + m[1] + '"') as string).slice(0, 300);
    } catch {
      return m[1].slice(0, 300);
    }
  }
  return msg.slice(0, 300);
}

type Page = {
  title: string | null;
  text: string;
  error: string | null;
  usd: number;
};

export default defineWorkflow(
  'tam-spotcheck',
  async (ctx, input: Input) => {
    const plan = input.plan;
    const mode = input.mode ?? 'examples';
    if (mode !== 'examples' && mode !== 'starter' && mode !== 'starter_quote')
      throw new PlanError(
        "mode must be 'examples', 'starter' or 'starter_quote'",
      );
    // @mermaid-node plan in:"input" out:"valid"
    const valid = validate(plan);
    const seed = String(
      input.seed ?? new Date().toISOString().replace(/\D/g, '').slice(0, 14),
    );
    const threshold = Number(input.threshold_usd ?? 10);
    const spentBefore = Number(input.spent_usd ?? 0);
    const room = Math.round((threshold - spentBefore) * 1e6) / 1e6;
    let spent = 0;

    const runSql: RunSql = async (
      sql: string,
      label: string,
    ): Promise<Row[]> => {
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
      // @mermaid-node sample in:"sql" out:"found"
      const found = (result.fields.rows.values ?? []) as Row[];
      const usd = Number(result.billing?.cost_usd ?? 0);
      spent += usd;
      if (usd > 0)
        throw new PlanError(
          `ABORTED: free_simple_company_search was billed $${usd}; it is expected to be free.`,
        );
      return found;
    };

    // ------------------------------------------------------------ homepage reads (paid, cheap)
    const readerName = input.reader ?? DEFAULT_READER;
    const reader = READERS[readerName];
    if (!reader)
      throw new PlanError(
        `reader must be one of ${Object.keys(READERS).join(', ')}`,
      );

    const fallbackName =
      input.fallback_reader ??
      (readerName === 'deepseek' ? 'contextdev' : 'deepseek');
    const fallback = fallbackName === 'none' ? null : READERS[fallbackName];
    if (fallbackName !== 'none' && !fallback)
      throw new PlanError(
        `fallback_reader must be one of ${Object.keys(READERS).join(', ')} or none`,
      );

    const callReader = async (name: string, url: string) => {
      const retry = {
        maximumAttempts: 1,
        initialIntervalMs: 1_000,
        maximumIntervalMs: 1_000,
      };
      if (name === 'deepseek')
        return ctx.tools.execute({
          staleAfterSeconds: 604_800,
          id: 'read_homepage_deepseek',
          tool: 'deepseek_fetch',
          input: { url },
          description: 'Read the homepage.',
          retry,
        });
      if (name === 'exa')
        return ctx.tools.execute({
          staleAfterSeconds: 604_800,
          id: 'read_homepage_exa',
          tool: 'exa_contents',
          input: { urls: [url], text: true },
          description: 'Read the homepage.',
          retry,
        });
      return ctx.tools.execute({
        staleAfterSeconds: 604_800,
        id: 'read_homepage',
        tool: 'contextdev_get_web_scrape_markdown',
        input: { url },
        description: 'Read the homepage.',
        retry,
      });
    };

    const judgeOn = (input.judge ?? 'llm') === 'llm'; // default: the AI judge (about $0.0001 an account); 'keywords' is the free fallback
    const JUDGE_UNIT = 0.0002,
      JUDGE_MAX = 0.015;
    const runJudge = async (
      graded: any,
      text: string,
    ): Promise<[any, number]> => {
      try {
        const result = await ctx.tools.execute({
          staleAfterSeconds: 604_800,
          id: 'standing_rule_judge',
          tool: 'ai_evaluate',
          input: judgeInput(
            graded,
            plan,
            cleanPage(text, graded.name, graded.domain),
          ),
          description:
            "Judge the homepage against the plan's standing category rules.",
          retry: {
            maximumAttempts: 1,
            initialIntervalMs: 1_000,
            maximumIntervalMs: 1_000,
          },
        });
        // {result: {answers: {id: {choice, probabilities}}, response: {modelId}}, extracted_json, meta: {model}}
        const r: any =
          (result.toolResponse as any)?.rawV2 ?? result.toolResponse ?? {};
        const res = r.result ?? r.data?.result ?? {};
        const answers =
          res.answers ?? r.extracted_json ?? r.data?.extracted_json ?? {};
        const judged = applyJudge(
          graded,
          plan,
          answers,
          r.meta?.model ?? res.response?.modelId ?? 'typesafe-ai/jev',
        );
        judged.verify = { ...judged.verify, judge: 'llm' };
        return [judged, Number(result.billing?.cost_usd ?? 0)];
      } catch (e: unknown) {
        graded.verify = { ...graded.verify, judge_error: providerMessage(e) };
        return [graded, 0];
      }
    };

    const readPage = async (name: string, url: string): Promise<Page> => {
      try {
        const result = await callReader(name, url);
        // @mermaid-node read in:"url" out:"scraped"
        const scraped = result.toolResponse as {
          view?: string;
          rawV2?: unknown;
        };
        const body =
          scraped?.view === 'data'
            ? (scraped.rawV2 as { data?: unknown })?.data
            : scraped?.rawV2;
        const [title, text] = pageText(body ?? {});
        return {
          title,
          text,
          error: null,
          usd: Number(result.billing?.cost_usd ?? 0),
        };
      } catch (e: unknown) {
        return { title: null, text: '', error: providerMessage(e), usd: 0 };
      }
    };

    /** Read each account's homepage under the threshold, 8 at a time, reserving the worst case per call. */
    const verifyAll = async (accounts: any[]) => {
      const todo = accounts.map((a) => ({ a, url: verifiableUrl(a) }));
      const pages = todo.filter((t) => t.url).length;
      const quote = {
        tool: reader.tool,
        reader: readerName,
        pages,
        unit_price: reader.price,
        fallback_reader: fallback ? fallbackName : null,
        est_usd:
          Math.round(pages * (reader.unit + (judgeOn ? JUDGE_UNIT : 0)) * 1e4) /
          1e4,
        worst_case_usd:
          Math.round(
            pages *
              (reader.unitMax +
                (fallback ? fallback.unitMax : 0) +
                (judgeOn ? JUDGE_MAX : 0)) *
              1e4,
          ) / 1e4,
        judge: judgeOn ? 'llm' : 'keywords',
        skipped_not_verifiable: todo.length - pages,
        what: "Read each account's homepage once and re-check its flag against what the site says.",
      };
      if (!fitsBudget(spentBefore + spent, quote.est_usd, threshold)) {
        const need = spentBefore + spent + quote.est_usd;
        return {
          accounts,
          ran: false,
          quote,
          needs_approval: true,
          reason: `This step (about $${quote.est_usd.toFixed(2)}) would bring the run to $${need.toFixed(2)}, over the $${threshold.toFixed(2)} threshold.`,
          suggested_threshold: nextThreshold(need, threshold),
        };
      }
      let reserved = 0;
      let readUsd = 0;
      let stopped: string | null = null;
      const out: any[] = new Array(todo.length);
      for (let i = 0; i < todo.length; i += 8) {
        await Promise.all(
          todo.slice(i, i + 8).map(async ({ a, url }, j) => {
            const k = i + j;
            if (!url) {
              out[k] = {
                ...JSON.parse(JSON.stringify(a)),
                verify: {
                  verdict: 'not_verifiable',
                  note: 'No website of its own to read.',
                },
              };
              return;
            }
            if (
              stopped ||
              spent + readUsd + reserved + reader.unitMax > room + 1e-9
            ) {
              stopped =
                stopped ??
                `Stopped before ${url}: the run would pass the $${threshold.toFixed(2)} threshold.`;
              out[k] = {
                ...JSON.parse(JSON.stringify(a)),
                verify: { verdict: 'not_run', note: stopped },
              };
              return;
            }
            reserved += reader.unitMax;
            const pg = await readPage(readerName, url);
            reserved -= reader.unitMax;
            readUsd += pg.usd;
            // @mermaid-node regrade in:"scraped" out:"graded"
            let graded = verifyAccount(a, plan, pg.text, pg.title, pg.error);
            graded.verify = { ...graded.verify, url, reader: readerName };
            if (
              graded.verify.verdict === 'unreadable' &&
              fallback &&
              spent + readUsd + reserved + fallback.unitMax <= room + 1e-9
            ) {
              reserved += fallback.unitMax;
              const pg2 = await readPage(fallbackName, url);
              reserved -= fallback.unitMax;
              readUsd += pg2.usd;
              const second = verifyAccount(
                a,
                plan,
                pg2.text,
                pg2.title,
                pg2.error,
              );
              // Only a page the second reader actually read counts: its errors (e.g. its own timeouts) say nothing about the site.
              if (!pg2.error && second.verify.verdict !== 'unreadable') {
                graded = second;
                graded.verify = {
                  ...graded.verify,
                  url,
                  reader: fallbackName,
                  first_reader: readerName,
                  first_reader_note: pg.error ?? 'no readable text',
                };
              } else
                graded.verify = { ...graded.verify, also_tried: fallbackName };
            }
            if (
              judgeOn &&
              pg.text.length >= 80 &&
              ((graded.standing_rules || []).length ||
                flagQuestion(graded, plan)) &&
              spent + readUsd + reserved + JUDGE_MAX <= room + 1e-9
            ) {
              reserved += JUDGE_MAX;
              const [judged, usd] = await runJudge(graded, pg.text);
              reserved -= JUDGE_MAX;
              readUsd += usd;
              graded = judged;
            }
            out[k] = graded;
          }),
        );
      }
      spent += readUsd;
      const counts = Object.fromEntries(
        VERIFY_VERDICTS.map((v) => [
          v,
          out.filter((x) => x.verify?.verdict === v).length,
        ]),
      );
      const confidence_after = Object.fromEntries(
        ['strong', 'tentative'].map((c) => [
          c,
          out.filter((x) => x.flag?.confidence === c).length,
        ]),
      );
      const rules = standingCategories(plan);
      const standing_rules = rules.length
        ? {
            rules: rules.map((c) => ({
              category_id: c.id,
              definition: c.definition ?? null,
              site_keywords: c.site_keywords ?? [],
            })),
            judge: judgeOn ? 'llm' : 'keywords',
            auto_excluded: out
              .filter((x) => x.excluded_by)
              .map((x) => x.domain || x.name),
            review: out
              .filter((x) => (x.review || []).length)
              .map((x) => x.domain || x.name),
            note:
              "Each homepage was checked against every confirmed category's standing rule. 'match' (strong evidence) auto-excludes; 'maybe' is tentative: " +
              (judgeOn
                ? 'the AI judge was unsure, so Claude should review them.'
                : "keyword evidence only (judge: 'keywords'), so Claude should review the 'maybe's."),
          }
        : null;
      if (standing_rules)
        Object.assign(standing_rules, {
          judged: out.filter((x) => x.verify?.judge === 'llm').length,
          judge_errors: out
            .filter((x) => x.verify?.judge_error)
            .map((x) => x.verify.judge_error)
            .slice(0, 3),
        });
      return {
        accounts: out,
        ran: true,
        quote,
        stopped,
        counts,
        confidence_after,
        standing_rules,
        spent_usd: Math.round(readUsd * 1e6) / 1e6,
      };
    };

    // ------------------------------------------------------------ starter quote (free: no calls)
    if (mode === 'starter_quote') {
      const prices: Record<string, number> = {};
      const searches: Record<string, any> = {};
      for (const f of checkFilters(plan)) {
        const sp = (input.checks || {})[String(f.check_id)] || {};
        prices[String(f.check_id)] = Number(sp.price_per_row_usd || 0);
        if (sp.search) searches[String(f.check_id)] = searchStats(f, sp);
      }
      return {
        mode,
        ran: true,
        quote: starterQuoteCore(
          plan,
          prices,
          (input as any).confirmed_fits ?? null,
          searches,
        ),
        cost_usd: 0,
      };
    }

    // ------------------------------------------------------------ starter
    // @mermaid-node mode in:"mode" out:"isStarter"
    const isStarter = mode === 'starter';
    if (isStarter) {
      const n = Math.trunc(Number(input.rows ?? 100));
      let data = await runSql(
        starterSql(plan, starterDraw(plan, n)),
        'starter',
      );
      // An estimated filter can't be applied in SQL: check each drawn account with its check, keep passes.
      let checkSummary: any = null;
      const ests = checkFilters(plan);
      let foundRows: any[] = [];
      if (ests.length) {
        // reuse before buying: step 2 fits and accounts that passed every check while estimating come first, free
        const rf: any = rulesFilter(plan);
        const left = new Set<string>(
          (rf?.left_out || []).map((d: any) => String(d).toLowerCase()),
        );
        const found = alreadyFound(plan).filter((d) => !left.has(d));
        if (found.length) {
          const fsql = starterSql(plan, Math.max(1, found.length)).replace(
            ' AND domain IS NOT NULL ',
            ` AND domain IS NOT NULL AND normalized_domain IN (${found.map((d) => lit(d)).join(', ')}) `,
          );
          foundRows = (await runSql(fsql, 'starter_found')).map((r: any) => ({
            ...r,
            _check: { passed: true, checks: [], already_found: true },
          }));
        }
        const skip = new Set<string>([
          ...left,
          ...foundRows.map((r: any) =>
            String(r.normalized_domain || r.domain || '').toLowerCase(),
          ),
        ]);
        data = data.filter(
          (r: any) =>
            !skip.has(
              String(r.normalized_domain || r.domain || '').toLowerCase(),
            ),
        );
        const specs0 = ests.map((f) => {
          const sp = (input.checks || {})[String(f.check_id)];
          if (!sp)
            throw new PlanError(
              `the plan has an estimated filter (${f.check_id}); pass its check spec in input.checks["${f.check_id}"]`,
            );
          return sp;
        });
        // cheapest first: each check runs only on accounts that passed the cheaper ones (tam.py starter)
        const order = checkOrder(
          plan,
          Object.fromEntries(
            specs0.map((sp: any) => [sp.id, Number(sp.price_per_row_usd || 0)]),
          ),
        );
        const specs = order.map((c) => specs0.find((sp: any) => sp.id === c));
        const price = specs.reduce(
          (a, sp) => a + Number(sp.price_per_row_usd || 0),
          0,
        );
        const est = Math.round(data.length * price * 1e4) / 1e4;
        if (!fitsBudget(spentBefore + spent, est, threshold))
          return {
            mode,
            ran: false,
            needs_approval: true,
            quote: { rows: data.length, est_usd: est },
            reason: `Checking ${data.length} drawn accounts (about $${est.toFixed(2)}) would pass the $${threshold.toFixed(2)} threshold.`,
            suggested_threshold: nextThreshold(spentBefore + est, threshold),
            cost_usd: Math.round(spent * 1e6) / 1e6,
          };
        const results: any[] = new Array(data.length);
        for (let i = 0; i < data.length; i += 8) {
          await Promise.all(
            data.slice(i, i + 8).map(async (r, j) => {
              const checks: any[] = [];
              for (const sp of specs) {
                const skip = checkSkip(sp, r);
                if (skip) {
                  checks.push({ ...skip, check_id: sp.id });
                  break;
                }
                try {
                  // a spec's `fetch` steps read pages first (e.g. homepage + /pricing) and pass their text to the judge
                  const extra: Record<string, string> = {};
                  let failed: any = null;
                  // a spec's `candidates` step (e.g. founders found by the company's website, identity checked)
                  const cd = sp.candidates;
                  let picked: any = null;
                  if (cd) {
                    const look = async (inp: any) => {
                      const cr = await ctx.tools.execute({
                        staleAfterSeconds: 604_800,
                        id: 'estimate_candidates',
                        tool: cd.tool,
                        input: inp,
                        description: `Check ${sp.label ?? sp.id}: find ${cd.as}.`,
                        retry: {
                          maximumAttempts: 2,
                          initialIntervalMs: 1_000,
                          maximumIntervalMs: 4_000,
                        },
                      });
                      spent += Number(cr.billing?.cost_usd ?? 0);
                      return pickCandidates(
                        cd,
                        r,
                        (cr.toolResponse as any)?.rawV2 ?? cr.toolResponse,
                      );
                    };
                    picked = await look(checkInput(cd, r));
                    if (!picked.values.length && cd.fallback_input) {
                      const p2 = await look(
                        checkInput({ input: cd.fallback_input }, r),
                      );
                      if (
                        p2.values.length ||
                        (p2.reason || '').includes('another company')
                      )
                        picked = p2;
                    }
                    if (!picked.values.length)
                      failed = candidatesFail(cd, picked);
                    else
                      extra[cd.as] = picked.values
                        .map(String)
                        .join(String(cd.join ?? ','));
                  }
                  if (failed) {
                    checks.push({ ...failed, check_id: sp.id });
                    break;
                  }
                  for (const st of sp.fetch || []) {
                    let txt = '';
                    try {
                      const fr = await ctx.tools.execute({
                        staleAfterSeconds: 604_800,
                        id: 'estimate_fetch',
                        tool: st.tool,
                        input: checkInput(st, r),
                        description: `Check ${sp.label ?? sp.id}: read the ${st.as} page.`,
                        retry: {
                          maximumAttempts: 2,
                          initialIntervalMs: 1_000,
                          maximumIntervalMs: 4_000,
                        },
                      });
                      spent += Number(fr.billing?.cost_usd ?? 0);
                      txt = fetchText(
                        (fr.toolResponse as any)?.rawV2 ?? fr.toolResponse,
                        st.chars ?? 3000,
                      );
                    } catch (e: unknown) {
                      if (!st.optional) {
                        failed = fetchFail(
                          st,
                          `didn't load (${providerMessage(e).slice(0, 120)})`,
                        );
                        break;
                      }
                    }
                    if (!txt && !st.optional) {
                      failed = fetchFail(st, 'no text');
                      break;
                    }
                    extra[st.as] = txt || '(no page)';
                  }
                  if (failed) {
                    checks.push({ ...failed, check_id: sp.id });
                    break;
                  }
                  const judge = async (ex: Record<string, string>) => {
                    const res = await ctx.tools.execute({
                      staleAfterSeconds: 604_800,
                      id: 'estimate_check',
                      tool: sp.tool,
                      input: checkInput(sp, r, ex),
                      description: `Check: ${sp.label ?? sp.id}.`,
                      retry: {
                        maximumAttempts: 2,
                        initialIntervalMs: 1_000,
                        maximumIntervalMs: 4_000,
                      },
                    });
                    spent += Number(res.billing?.cost_usd ?? 0);
                    return checkResult(
                      sp,
                      r,
                      (res.toolResponse as any)?.rawV2 ?? res.toolResponse,
                    );
                  };
                  let one: any;
                  try {
                    one = await judge(extra);
                  } catch (e: unknown) {
                    // one bad candidate can fail a call over all of them ('Profile not found'): one at a time (tam.py run_check)
                    if (!cd) throw e;
                    const notFound = {
                      passed: false,
                      value: null,
                      found: null,
                      same_company: true,
                      reason: `${sp.match.what || sp.match.field}: profile not found`,
                    };
                    if (picked.values.length < 2) {
                      if (
                        !providerMessage(e).toLowerCase().includes('not found')
                      )
                        throw e;
                      one = notFound;
                    } else {
                      let lastErr: unknown = e;
                      for (const v of picked.values) {
                        try {
                          const r1 = await judge({
                            ...extra,
                            [cd.as]: String(v),
                          });
                          if (!one || r1.passed || !one.value) one = r1;
                          if (r1.passed) break;
                        } catch (e2: unknown) {
                          lastErr = e2;
                          if (
                            !one &&
                            providerMessage(e2)
                              .toLowerCase()
                              .includes('not found')
                          )
                            one = notFound;
                        }
                      }
                      if (!one) throw lastErr;
                    }
                  }
                  const c = {
                    ...one,
                    ...(cd ? { candidates: picked.found } : {}),
                    check_id: sp.id,
                  };
                  checks.push(c);
                  if (!c.passed) break;
                } catch (e: unknown) {
                  results[i + j] = { error: providerMessage(e) };
                  return;
                }
              }
              results[i + j] = {
                passed: checks.every((c) => c.passed),
                checks,
              };
            }),
          );
        }
        checkSummary = {
          how: `each drawn account was checked with ${specs.map((sp) => sp.id).join(', ')}, cheapest first; only passes are kept`,
          already_found: foundRows.length,
          drawn: data.length,
          passed: results.filter((c) => c.passed).length,
          failed: results.filter((c) => c.passed === false).length,
          errors: results.filter((c) => c.error).length,
        };
        data = [
          ...foundRows,
          ...data
            .map((r, i) => ({ ...r, _check: results[i] }))
            .filter((r) => r._check.passed),
        ].slice(0, n);
      }
      // @mermaid-node deck in:"valid" out:"starterRows"
      let starterRows: Record<string, any>[] = data.map((r) => {
        const row = starterRow(r);
        if (ests.length)
          row.check = (r._check.checks || [])
            .map((c: any) => `${c.check_id}: ${c.reason}`)
            .join('; ');
        return row;
      });
      let verifySummary: any = null;
      let excluded: Record<string, any>[] = [];
      if (input.verify) {
        const v = await verifyAll(
          starterRows.map((r) => ({ ...r, name: r.company_name })),
        );
        verifySummary = { ...v, accounts: undefined };
        if (v.ran) {
          const all = v.accounts.map((a: any, i: number) => ({
            ...starterRows[i],
            homepage_title: a.verify?.title ?? '',
            verify_verdict: a.verify?.verdict ?? '',
            flag: a.flag?.label ?? '',
            flag_reason: a.flag
              ? `${a.flag.reason} ${(a.flag.evidence || []).map((e: any) => e.text).join(' · ')}`.trim()
              : '',
            flag_confidence: a.flag?.confidence ?? '',
            standing_rule_review: (a.review || []).join(', '),
            excluded_by: a.excluded_by ?? '',
          }));
          // a standing rule matched on strong evidence: auto-excluded, returned separately for the record
          excluded = all.filter((r: any) => r.excluded_by);
          starterRows = all
            .filter((r: any) => !r.excluded_by)
            .map(({ excluded_by, ...r }: any) => r);
        }
      }
      const seen = new Map<string, number>();
      const keyed = starterRows.map((r) => {
        const d = String(r.domain || r.linkedin_url || r.company_name);
        const k = (seen.get(d) ?? 0) + 1;
        seen.set(d, k);
        return { ...r, row_key: k === 1 ? d : `${d}#${k}` };
      });
      // @mermaid-node rows in:"starterRows" type:"dataset" out:"starter"
      const starter = await ctx.dataset('starter', keyed).run({
        key: (row) => String(row.row_key),
        description: 'Keep the starter companies.',
      });
      // @mermaid-node outs in:"starter" out:"$output" show:"count"
      return {
        mode,
        rows_requested: n,
        count: await starter.count(),
        // A string, so `starter` is the output's only list and `--csv-out FILE` picks it.
        columns: [
          ...STARTER_COLUMNS,
          ...(ests.length ? ['check'] : []),
          ...(input.verify
            ? [
                'homepage_title',
                'verify_verdict',
                'flag',
                'flag_reason',
                'flag_confidence',
                'standing_rule_review',
              ]
            : []),
          'row_key',
        ].join(','),
        starter,
        source: 'free_simple_company_search',
        what: 'Companies of the final TAM with a website, largest size band first, then by domain.',
        // a string, so `starter` stays the only list (--csv-out); the auto-excluded rows, for the record
        excluded_by_standing_rules: JSON.stringify(excluded),
        excluded_count: excluded.length,
        check: checkSummary,
        verify: verifySummary,
        spent_before_usd: spentBefore,
        threshold_usd: threshold,
        cost_usd: Math.round(spent * 1e6) / 1e6,
      };
    }

    // ------------------------------------------------------------ examples + bad fits
    // Enough random accounts per segment that the deck can skip flagged rows and repeated cities.
    const deckSize = Math.trunc(Number(input.deck_size ?? 25));
    const buckets = (plan.segments || []).length + 1;
    const per = Math.trunc(
      Number(
        input.per ?? Math.max(5, Math.ceil((deckSize * 0.72) / buckets) + 3),
      ),
    );
    const ex = await examples(plan, per, seed, runSql);
    const bf = await badfits(
      plan,
      Math.trunc(Number(input.badfits_per ?? 3)),
      seed,
      runSql,
    );
    const deck = composeDeck(ex, bf, deckSize);
    let finalDeck = deck;
    let verifySummary: any = null;
    let verifiedCandidates: any[] | null = null;
    if (input.verify) {
      if (input.verify_scope === 'all') {
        const pool = [...bf.candidates, ...Object.values(ex.by_segment).flat()];
        const v = await verifyAll(pool);
        verifySummary = { ...v, accounts: undefined };
        const byKey = new Map<string, any>(
          v.accounts.map((a: any) => [
            String(a.id) + '|' + String(a.found_by ?? 'example'),
            a,
          ]),
        );
        finalDeck = deck.map((d: any) => ({
          ...(byKey.get(String(d.id) + '|' + String(d.found_by ?? 'example')) ??
            d),
          order: d.order,
        }));
        verifiedCandidates = v.accounts;
      } else {
        const v = await verifyAll(deck);
        verifySummary = { ...v, accounts: undefined };
        finalDeck = v.accounts.map((a: any, i: number) => ({
          ...a,
          order: deck[i].order,
        }));
      }
    }
    // ------------------------------------------------------------ enrich cards (opt-in, paid)
    let enrichSummary: any = null;
    if (input.enrich) {
      const est =
        Math.round(
          finalDeck.length *
            (0.0087 + (input.judge === 'llm' ? 0.0002 : 0)) *
            1e4,
        ) / 1e4;
      if (!fitsBudget(spentBefore + spent, est, threshold)) {
        enrichSummary = {
          ran: false,
          needs_approval: true,
          est_usd: est,
          reason: `Enriching ${finalDeck.length} cards (about $${est.toFixed(2)}) would pass the $${threshold.toFixed(2)} threshold.`,
        };
      } else {
        let usd = 0;
        const retry = {
          maximumAttempts: 1,
          initialIntervalMs: 1_000,
          maximumIntervalMs: 1_000,
        };
        const one = async (card: any) => {
          const c = {
            ...card,
            logo: null,
            logo_source: null,
            homepage_text: null,
            summary: null,
            summary_source: 'homepage',
          };
          const url = verifiableUrl(c);
          if (!url)
            return {
              ...c,
              enrich: { usable: false, errors: ['no website of its own'] },
            };
          const errors: string[] = [];
          const domain = url
            .replace('https://', '')
            .replace(/^www[.]/, '')
            .toLowerCase();
          const [b, h] = await Promise.all([
            ctx.tools
              .execute({
                staleAfterSeconds: 604_800,
                id: 'card_brand',
                tool: BRAND_TOOL,
                input: {
                  domain,
                  timeoutOpts: {
                    milliseconds: 25_000,
                    behavior: 'return-partial',
                  },
                },
                description: 'Brand logo for the card.',
                retry,
              })
              .catch((e: unknown) => {
                errors.push('brand: ' + providerMessage(e));
                return null;
              }),
            ctx.tools
              .execute({
                staleAfterSeconds: 604_800,
                id: 'read_homepage',
                tool: 'contextdev_get_web_scrape_markdown',
                input: { url },
                description: 'Read the homepage.',
                retry,
              })
              .catch((e: unknown) => {
                errors.push('homepage: ' + providerMessage(e));
                return null;
              }),
          ]);
          for (const r of [b, h]) usd += Number(r?.billing?.cost_usd ?? 0);
          const braw: any = (b?.toolResponse as any)?.rawV2 ?? b?.toolResponse;
          const pick = pickLogo(braw?.brand);
          c.logo_source = pick ? pick.url : null;
          if (h) {
            const scraped = h.toolResponse as {
              view?: string;
              rawV2?: unknown;
            };
            const body =
              scraped?.view === 'data'
                ? (scraped.rawV2 as { data?: unknown })?.data
                : scraped?.rawV2;
            const [ttl, text] = pageText(body ?? {});
            const parked = parkedReason(text, ttl);
            if (parked) errors.push('homepage is a placeholder: ' + parked);
            else c.homepage_text = homepageSnippet(text);
          }
          if (input.judge === 'llm' && c.homepage_text) {
            try {
              const r = await ctx.tools.execute({
                staleAfterSeconds: 604_800,
                id: 'card_summary',
                tool: 'ai_inference',
                input: summaryInput(c, c.homepage_text),
                description: 'One-line summary for the card.',
                retry,
              });
              usd += Number(r.billing?.cost_usd ?? 0);
              c.summary = parseSummary(
                (r.toolResponse as any)?.rawV2 ?? r.toolResponse,
              );
            } catch (e: unknown) {
              errors.push('summary: ' + providerMessage(e));
            }
          }
          return {
            ...c,
            enrich: { usable: !!(c.logo_source || c.homepage_text), errors },
          };
        };
        const enriched: any[] = [];
        for (let i = 0; i < finalDeck.length; i += 8)
          enriched.push(
            ...(await Promise.all(finalDeck.slice(i, i + 8).map(one))),
          );
        spent += usd;
        finalDeck = enriched;
        enrichSummary = {
          ran: true,
          cards: enriched.length,
          with_logo_source: enriched.filter((c) => c.logo_source).length,
          with_homepage_text: enriched.filter((c) => c.homepage_text).length,
          with_summary: enriched.filter((c) => c.summary).length,
          unusable: enriched.filter((c) => !c.enrich.usable).length,
          cost_usd: Math.round(usd * 1e6) / 1e6,
          note:
            (input.judge === 'llm'
              ? ''
              : 'summary is null: Claude writes the one-line summaries from homepage_text. ') +
            "logo is null in the play (it can't convert images); tam.py examples --enrich makes the 96px PNG data: URIs. Cards whose brand and homepage both fail are not replaced here (tam.py does that).",
        };
      }
    }
    // Flagged cards keep segment null, as tam.py's badfits does.
    // @mermaid-node out in:"valid" out:"$output" show:"deck_counts"
    return {
      mode,
      seed,
      deck: finalDeck,
      deck_counts: {
        cards: finalDeck.length,
        flagged: finalDeck.filter((d: any) => d.flag).length,
        strong: finalDeck.filter((d: any) => d.flag?.confidence === 'strong')
          .length,
        tentative: finalDeck.filter(
          (d: any) => d.flag?.confidence === 'tentative',
        ).length,
      },
      examples: ex,
      badfits: verifiedCandidates
        ? { ...bf, verified: verifiedCandidates }
        : bf,
      verify: verifySummary,
      enrich: enrichSummary,
      spent_before_usd: spentBefore,
      threshold_usd: threshold,
      cost_usd: Math.round(spent * 1e6) / 1e6,
    };
  },
  {
    description:
      'Spot-check a Build TAM plan: about 25 real example accounts across segments with likely bad fits flagged on purpose (evidence, strong/tentative confidence, a category question), or a free starter list of the final TAM as a CSV. Optional homepage reads (about $0.001 a page) confirm or downgrade each flag.',
  },
);
