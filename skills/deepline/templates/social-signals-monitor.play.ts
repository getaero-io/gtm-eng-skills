/** @mermaid social-signals-monitor
flowchart TD
  engaged[Read who engaged with our posts] --> pool
  viewed[Read who viewed our LinkedIn profiles] --> pool
  mentioned[Search for people mentioning our brand] --> pool
  complained[Search for people complaining about competitors] --> pool
  asked[Search for people asking about our problem] --> pool
  pool[("Net-new social signals")] --> loop
  subgraph loop["For each new signal"]
    judge[Judge relevance and ICP fit] --> fit{"Relevant and fits our ICP?"}
    fit -->|Yes| keep[Keep for scoring and review]
    fit -->|No| skip[Keep, marked not a fit]
  end
  loop -->|Every run| digest[Post the daily digest to Slack]
*/
/* eslint-disable @typescript-eslint/no-explicit-any -- Template Play reads untyped storage rows and the Play runtime context; agents copy and adapt it per workspace. */
import { definePlay } from 'deepline';

// Social signal monitor — template from the deepline social monitoring recipe.
// Finds ICP buyers on X and LinkedIn who (1) engage with your posts, (2) view your LinkedIn profile,
// (3) mention your brand, (4) complain about a competitor, or (5) ask about a problem you solve.
// Every signal lands in one table (storage.social_signals_monitor_signals) with an ICP judgment, and a daily
// digest goes to Slack. The judge learns from swipe labels in storage.icp_labels (icp-spotcheck skill).
//
// Fill in CONFIG. Sources you do not use can be switched off.

// ---------------------------------------------------------------- CONFIG
const CONFIG = {
  brand: {
    name: 'Acme',
    /** Words that must appear for a post to count as a brand mention. */
    match: /\bacme\b/i,
    /** X search for brand mentions. */
    xQuery: '"acme"',
    /** LinkedIn post search for brand mentions. */
    linkedinQuery: '"Acme"',
    /** What the brand is, so the judge can drop unrelated meanings of the name. */
    about: 'Acme, a B2B software company that sells <what you sell>',
  },
  competitors: {
    names: ['CompetitorOne', 'CompetitorTwo'],
    xQuery:
      '("CompetitorOne" OR "CompetitorTwo") (expensive OR frustrated OR switching OR alternative OR "moving off" OR hate)',
    linkedinQuery:
      '"CompetitorOne alternative" OR "CompetitorTwo alternative" OR "switching from CompetitorOne"',
  },
  problem: {
    /** One sentence: the problem you solve, used to judge whether a post is a real question about it. */
    description: 'finding and enriching B2B contact data',
    xQuery:
      '("data enrichment" OR "email finder") (recommend OR "anyone use" OR "what do you use" OR "looking for")',
    linkedinQuery: '"enrichment tool recommendations" OR "best data provider"',
  },
  /** Who you sell to. The judge reads this first. */
  icp: 'Heads of sales, RevOps and growth leaders, and founders running outbound at B2B software companies with 10-500 employees. Not: recruiters, job seekers, students, vendors pitching their own product, our own team.',
  /** Your own people and domains: never a lead. */
  team: {
    names: ['Your Name'],
    handles: ['your-linkedin-slug', 'yourxhandle'],
    domains: ['acme.com'],
  },
  /** Engagement on your posts comes from Deepline monitors (deploy them first, see the skill). */
  engagement: { enabled: false },
  /** Profile views come from a lemlist Signal Agent of type linkedinProfileViews. Off if you do not use lemlist. */
  profileViews: { enabled: false, memberNames: {} as Record<string, string> },
  slack: { channel: '', mentionUserId: '' },
  icpThreshold: 0.7,
  icpProfile: 'default', // which learned ICP rules to use (icp-spotcheck skill)
};
// ---------------------------------------------------------------- end CONFIG

type Input = {
  slack_channel?: string;
  slack_mention?: string;
  lookback_hours?: number;
};
type Row = Record<string, any>;
type SignalType =
  | 'engagement'
  | 'profile_view'
  | 'brand_mention'
  | 'competitor_complaint'
  | 'problem_question';
type Signal = {
  key: string;
  signal_type: SignalType;
  signal_detail: string;
  person_name: string;
  headline: string;
  person_url: string;
  company: string;
  company_domain: string;
  platform: 'linkedin' | 'x';
  evidence_text: string;
  evidence_url: string;
  signal_at: string;
  source: string;
};

const MAX_LABEL_EXAMPLES = 24;
const LABEL: Record<SignalType, string> = {
  engagement: ':speech_balloon: Engaged with our posts',
  profile_view: ':eyes: Viewed our profile',
  brand_mention: `:mega: Mentioned ${CONFIG.brand.name}`,
  competitor_complaint: ':rage: Complained about a competitor',
  problem_question: ':question: Asked about a problem we solve',
};
const RELEVANCE: Record<SignalType, string> = {
  engagement: 'Answer yes.',
  profile_view: 'Answer yes.',
  brand_mention: `Is this post genuinely about ${CONFIG.brand.about}? Other meanings of the word, and our own team promoting it, are NOT.`,
  competitor_complaint: `Is the author complaining about, frustrated with, or moving away from one of: ${CONFIG.competitors.names.join(', ')}? Neutral mentions, news and the competitor's own staff are NOT.`,
  problem_question: `Is the author asking for help with, or recommendations for, ${CONFIG.problem.description}? A vendor promoting its own tool, a job post, or an opinion with no question is NOT.`,
};
const ICP_INSTRUCTIONS = `Is this person a likely buyer or champion for us? Our ICP: ${CONFIG.icp} Judge from the headline first, then the evidence. When \`examples\` is present, it holds people a teammate already labeled fit or not_fit, with their reasons: follow the pattern they show. When \`rules\` is present, it is the ICP rubric learned from those labels: apply every rule.`;

const rec = (v: unknown): Row =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {};
const str = (v: unknown): string =>
  typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v);
const num = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : 0;
const clip = (v: string, n: number) =>
  v.replace(/\s+/g, ' ').trim().slice(0, n);
const liSlug = (u: string): string =>
  (/linkedin\.com\/in\/([^/?#]+)/i.exec(u)?.[1] ?? '').toLowerCase();
const personKey = (s: Pick<Signal, 'person_url' | 'person_name'>): string =>
  liSlug(s.person_url)
    ? `li:${liSlug(s.person_url)}`
    : s.person_url
      ? s.person_url.toLowerCase()
      : `name:${s.person_name.toLowerCase()}`;
const answersOf = (r: unknown): Row =>
  rec(rec(rec(rec(r).toolResponse).rawV2).result).answers;
const TEAM_NAMES = new Set(CONFIG.team.names.map((n) => n.toLowerCase()));
const TEAM_HANDLES = new Set(CONFIG.team.handles.map((h) => h.toLowerCase()));
const TEAM_DOMAINS = new Set(CONFIG.team.domains.map((d) => d.toLowerCase()));
const isTeam = (s: Signal): boolean =>
  TEAM_NAMES.has(s.person_name.toLowerCase().trim()) ||
  TEAM_DOMAINS.has(s.company_domain) ||
  TEAM_HANDLES.has(
    (
      /(?:linkedin\.com\/in|x\.com)\/([^/?#]+)/i.exec(s.person_url)?.[1] ?? ''
    ).toLowerCase(),
  );

async function exists(ctx: any, name: string): Promise<boolean> {
  const rows = await ctx.customerDb.query(
    `select to_regclass('${name}') is not null as ok`,
    { id: 'table-exists' },
  );
  return Boolean(rows[0]?.ok);
}

async function readEngagement(ctx: any, since: string): Promise<Signal[]> {
  if (!CONFIG.engagement.enabled) return [];
  const out: Signal[] = [];
  const tables = [
    [
      'deepline_native.deepline_native_contact_social_engagements',
      'our team’s post',
    ],
    [
      'deepline_native.deepline_native_company_social_engagements',
      'our company post',
    ],
  ];
  for (const [table, whose] of tables) {
    if (!(await exists(ctx, table))) continue;
    const rows: Row[] = await ctx.customerDb.query(
      `select event_id, engagement_type, engagement_content, post_url, post_content, author_first_name, author_last_name,
          author_title, author_profile_url, author_company_name, lower(author_company_domain) as author_company_domain,
          discovered_at::text as discovered_at
        from ${table} where discovered_at >= ${since} and coalesce(author_profile_type, '') <> 'company'`,
      { id: 'engagements', maxRows: 5000 },
    );
    for (const r of rows) {
      const commented = str(r.engagement_type)
        .toLowerCase()
        .includes('comment');
      out.push({
        key: `engagement:${r.event_id}`,
        signal_type: 'engagement',
        signal_detail: `${commented ? 'Commented on' : 'Reacted to'} ${whose}`,
        person_name: clip(
          `${str(r.author_first_name)} ${str(r.author_last_name)}`,
          120,
        ),
        headline: clip(str(r.author_title), 240),
        person_url: str(r.author_profile_url),
        company: str(r.author_company_name),
        company_domain: str(r.author_company_domain),
        platform: 'linkedin',
        evidence_text: clip(
          commented ? str(r.engagement_content) : str(r.post_content),
          600,
        ),
        evidence_url: str(r.post_url),
        signal_at: str(r.discovered_at),
        source: 'deepline engagement monitor',
      });
    }
  }
  return out;
}

async function readProfileViews(ctx: any, cutoffMs: number): Promise<Signal[]> {
  if (!CONFIG.profileViews.enabled) return [];
  const raw: Row[] = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const res = await ctx.tools.execute({
      id: 'profile_views',
      tool: 'lemlist_get_signals',
      input: { type: 'linkedinProfileViews', limit: 100, offset },
      description: 'Read recent LinkedIn profile views from lemlist.',
      staleAfterSeconds: 0,
    });
    const list: Row[] = Array.isArray(
      rec(rec(rec(res).toolResponse).rawV2).data,
    )
      ? rec(rec(rec(res).toolResponse).rawV2).data
      : [];
    const fresh = list.filter(
      (s) =>
        s.type === 'linkedinProfileViews' &&
        Date.parse(str(s.receivedAt)) >= cutoffMs,
    );
    raw.push(...fresh);
    if (list.length < 100 || fresh.length < list.length) break;
  }
  return raw.map((s) => {
    const c = rec(s.contact);
    const co = rec(s.company);
    const sd = rec(s.signalData);
    const viewed =
      CONFIG.profileViews.memberNames[
        str(sd.linkedinProfileViewsUserId) || str(sd.userId)
      ];
    return {
      key: `profile_view:${s._id}`,
      signal_type: 'profile_view' as const,
      signal_detail: `Viewed ${viewed ? `${viewed}'s` : 'our'} LinkedIn profile`,
      person_name: clip(`${str(c.firstName)} ${str(c.lastName)}`, 120),
      headline: clip(str(c.jobTitle), 240),
      person_url: str(c.linkedinUrl),
      company: str(co.name),
      company_domain: str(co.domain).toLowerCase(),
      platform: 'linkedin' as const,
      evidence_text: 'Viewed one of our LinkedIn profiles',
      evidence_url: str(c.linkedinUrl),
      signal_at: str(s.receivedAt),
      source: 'lemlist profile views',
    };
  });
}

/** One X search + one LinkedIn search, normalized. */
async function searchBoth(
  ctx: any,
  type: SignalType,
  xQuery: string,
  linkedinQuery: string,
  detail: string,
  xCutoffMs: number,
): Promise<Signal[]> {
  const [xRes, liRes] = await Promise.all([
    xQuery
      ? ctx.tools.execute({
          id: 'search_x',
          tool: 'scrapecreators_twitter_search_posts',
          input: { query: xQuery },
          description: `X posts: ${type}.`,
          staleAfterSeconds: 0,
        })
      : null,
    linkedinQuery
      ? ctx.tools.execute({
          id: 'search_linkedin',
          tool: 'harvestapi_search_posts',
          input: { search: linkedinQuery, postedLimit: '24h', sortBy: 'date' },
          description: `LinkedIn posts from the last 24h: ${type}.`,
          staleAfterSeconds: 0,
        })
      : null,
  ]);
  const tweets: Row[] = rec(rec(rec(xRes).toolResponse).rawV2).posts ?? [];
  const posts: Row[] = rec(rec(rec(liRes).toolResponse).rawV2).elements ?? [];
  // X search returns posts Google indexed, some of them old: keep the last 24h, like the LinkedIn search.
  const fromX: Signal[] = tweets
    .filter((t) => Date.parse(str(rec(t.legacy).created_at)) >= xCutoffMs)
    .map((t) => {
      const post = rec(t.legacy);
      // Search results carry no author object; the handle is in the post URL.
      const handle = str(t.url).match(/x\.com\/([^/]+)\/status\//)?.[1] ?? '';
      return {
        key: `${type}:x:${str(t.rest_id)}`,
        signal_type: type,
        signal_detail: `${detail} on X`,
        person_name: handle ? `@${handle}` : '',
        headline: '',
        person_url: handle ? `https://x.com/${handle}` : '',
        company: '',
        company_domain: '',
        platform: 'x',
        evidence_text: clip(str(post.full_text), 600),
        evidence_url: str(t.url),
        signal_at: str(post.created_at),
        source: 'X search',
      };
    });
  const fromLinkedIn: Signal[] = posts
    .filter((p) => !rec(p.author).type || str(rec(p.author).type) === 'profile')
    .map((p) => {
      const a = rec(p.author);
      return {
        key: `${type}:linkedin:${str(p.id)}`,
        signal_type: type,
        signal_detail: `${detail} on LinkedIn`,
        person_name: str(a.name),
        headline: clip(str(a.info), 240),
        person_url: a.publicIdentifier
          ? `https://www.linkedin.com/in/${str(a.publicIdentifier)}`
          : '',
        company: '',
        company_domain: '',
        platform: 'linkedin',
        evidence_text: clip(str(p.content), 600),
        evidence_url: str(p.linkedinUrl),
        signal_at: str(rec(p.postedAt).date),
        source: 'LinkedIn search',
      };
    });
  return [...fromX, ...fromLinkedIn].filter(
    (s) => s.evidence_url && s.person_name,
  );
}

async function readSwipeLabels(ctx: any): Promise<Row[]> {
  if (!(await exists(ctx, 'storage.icp_labels'))) return [];
  const half = MAX_LABEL_EXAMPLES / 2;
  const cols: Row[] = await ctx.customerDb.query(
    `select column_name from information_schema.columns where table_schema = 'storage' and table_name = 'icp_labels'`,
    { id: 'label-columns' },
  );
  const has = new Set(cols.map((c) => String(c.column_name)));
  const pick = [
    'person_name',
    'headline',
    'evidence_text',
    'verdict',
    'reason',
    'title',
    'company',
    'what_they_do',
  ]
    .filter((c) => has.has(c))
    .join(', ');
  const rows: Row[] = await ctx.customerDb.query(
    `select * from (
        (select ${pick} from storage.icp_labels where verdict = 'fit' order by labeled_at desc limit ${half})
        union all
        (select ${pick} from storage.icp_labels where verdict = 'not_fit' order by labeled_at desc limit ${half})
      ) labels`,
    { id: 'labels', maxRows: MAX_LABEL_EXAMPLES },
  );
  return rows.map((l) => ({
    person: str(l.person_name),
    headline: clip(str(l.headline), 160),
    title: str(l.title),
    company: str(l.company),
    company_does: clip(str(l.what_they_do), 160),
    label: str(l.verdict),
    reason: clip(str(l.reason), 200),
  }));
}

// Active ICP rules learned by the icp-learn Play (icp-spotcheck skill). Empty until the first learning pass.
async function readIcpRules(ctx: any): Promise<string[]> {
  if (!(await exists(ctx, 'storage.icp_rules'))) return [];
  const rows: Row[] = await ctx.customerDb.query(
    `select kind, rule from storage.icp_rules where icp = '${CONFIG.icpProfile.replace(/'/g, "''")}' and status = 'active' order by id`,
    { id: 'icp-rules', maxRows: 40 },
  );
  return rows.map((r) => `${str(r.kind).toUpperCase()}: ${str(r.rule)}`);
}

function digestText(rows: Row[], hours: number, mention: string): string {
  const fits = rows
    .filter((r) => r.is_icp)
    .sort((a, b) => b.icp_probability - a.icp_probability);
  const lines = [
    `${mention ? `<@${mention}> ` : ''}*Daily social signals* · ${fits.length} ICP-fit of ${rows.length} new (last ${hours}h)`,
  ];
  for (const t of Object.keys(LABEL) as SignalType[]) {
    const all = rows.filter((r) => r.signal_type === t);
    lines.push(
      `${LABEL[t]}: *${all.filter((r) => r.is_icp).length}* fit / ${all.length} new`,
    );
  }
  const top = fits.slice(0, 12);
  if (top.length) lines.push('', '*Top ICP signals*');
  for (const r of top) {
    const who = r.person_url
      ? `<${r.person_url}|${clip(r.person_name, 60)}>`
      : clip(r.person_name, 60);
    const head = r.headline
      ? ` · ${clip(r.headline, 70).replace(/[<>&|]/g, ' ')}`
      : '';
    const ev = r.evidence_url ? ` · <${r.evidence_url}|evidence>` : '';
    lines.push(
      `• ${who}${head} — ${r.signal_detail} (ICP ${Math.round(r.icp_probability * 100)}%)${ev}`,
    );
  }
  if (fits.length > top.length)
    lines.push(
      `…and ${fits.length - top.length} more in storage.social_signals_monitor_signals`,
    );
  return lines.join('\n');
}

export default definePlay(
  'social-signals-monitor',
  async (ctx, rawInput: Input) => {
    const input = rawInput ?? {};
    const channel = input.slack_channel ?? CONFIG.slack.channel;
    const mention = input.slack_mention ?? CONFIG.slack.mentionUserId;
    const hours = Math.max(
      1,
      Math.min(24 * 14, Math.floor(input.lookback_hours ?? 26)),
    );
    const since = `now() - interval '${hours} hours'`;
    const nowMs = await ctx.step('clock', () => Date.now(), {
      staleAfterSeconds: 0,
    });

    // @mermaid-node engaged in:"since" out:"engagement"
    const engagement = await readEngagement(ctx, since);
    // @mermaid-node viewed in:"nowMs,hours" out:"profileViews"
    const profileViews = await readProfileViews(ctx, nowMs - hours * 3_600_000);
    // @mermaid-node mentioned in:"nowMs" out:"mentions"
    const mentions = (
      await searchBoth(
        ctx,
        'brand_mention',
        CONFIG.brand.xQuery,
        CONFIG.brand.linkedinQuery,
        `Mentioned ${CONFIG.brand.name}`,
        nowMs - 24 * 3_600_000,
      )
    ).filter((s) => CONFIG.brand.match.test(s.evidence_text));
    // @mermaid-node complained in:"nowMs" out:"complaints"
    const complaints = await searchBoth(
      ctx,
      'competitor_complaint',
      CONFIG.competitors.xQuery,
      CONFIG.competitors.linkedinQuery,
      'Talked about a competitor',
      nowMs - 24 * 3_600_000,
    );
    // @mermaid-node asked in:"nowMs" out:"questions"
    const questions = await searchBoth(
      ctx,
      'problem_question',
      CONFIG.problem.xQuery,
      CONFIG.problem.linkedinQuery,
      'Asked about a problem we solve',
      nowMs - 24 * 3_600_000,
    );

    const examples = await readSwipeLabels(ctx);
    const rules = await readIcpRules(ctx);
    const collected = [
      ...engagement,
      ...profileViews,
      ...mentions,
      ...complaints,
      ...questions,
    ].filter((s) => s.person_name && !isTeam(s));
    const unique = [
      ...new Map(
        collected.map((s) => [s.key, { ...s, person_key: personKey(s) }]),
      ).values(),
    ];
    ctx.log(
      `collected ${unique.length} candidate signals in the last ${hours}h; ${examples.length} swipe labels loaded`,
    );

    // @mermaid-node pool type:"dataset" in:"unique" out:"signals"
    const signals = await ctx
      .dataset('signals', unique)
      // @mermaid-node judge out:"judgment"
      .withColumn('judgment', (row, rowCtx) =>
        rowCtx.tools.execute({
          id: 'judge_icp',
          tool: 'ai_evaluate',
          input: {
            questions: {
              is_icp: { type: 'boolean', instructions: ICP_INSTRUCTIONS },
              is_relevant: {
                type: 'boolean',
                instructions: RELEVANCE[row.signal_type as SignalType],
              },
            },
            state: {
              signal: row.signal_detail,
              person: row.person_name,
              headline: row.headline,
              company: row.company,
              evidence: row.evidence_text.replace(/\{\{|\}\}/g, ' '),
              ...(examples.length ? { examples } : {}),
              ...(rules.length ? { rules } : {}),
            },
          },
          description: 'Judge relevance and ICP fit.',
          staleAfterSeconds: 0,
        }),
      )
      .withColumn(
        'icp_probability',
        (row) =>
          Math.round(
            num(rec(answersOf(row.judgment).is_icp).probability) * 100,
          ) / 100,
      )
      .withColumn(
        'real_question',
        (row) =>
          num(rec(answersOf(row.judgment).is_relevant).probability) >= 0.6,
      )
      // @mermaid-node fit type:"decision" in:"row.icp_probability" out:"is_icp"
      .withColumn(
        'is_icp',
        (row) =>
          row.real_question && row.icp_probability >= CONFIG.icpThreshold,
      )
      // @mermaid-node keep arm:"run" out:"fit"
      .withColumn('fit', {
        run: () => 'Fits our ICP',
        runIf: (row) => row.is_icp,
      })
      // @mermaid-node skip arm:"else" out:"not_fit"
      .withColumn('not_fit', {
        run: () => 'Not a fit',
        runIf: (row) => !row.is_icp,
      })
      .withColumn('status', (row) =>
        row.is_icp
          ? 'Fits our ICP'
          : row.real_question
            ? 'Not a fit'
            : 'Not relevant',
      )
      .run({
        key: 'key',
        mode: 'net_new',
        description: 'Judge each new social signal.',
        undrawnColumns: ['icp_probability', 'real_question', 'status'],
      });

    const rows: Row[] = [];
    for await (const r of signals) rows.push(r as Row);
    const fitCount = (t: SignalType) =>
      rows.filter((r) => r.is_icp && r.signal_type === t).length;

    // @mermaid-node digest in:"rows" out:"digest"
    const digest =
      channel === ''
        ? 'Not posted: no Slack channel given'
        : await ctx.tools
            .execute({
              id: 'slack_digest',
              tool: 'slack_post_message',
              input: {
                channel,
                text: digestText(rows, hours, mention),
                unfurl_links: false,
                unfurl_media: false,
              },
              description: 'Post the daily social signal digest to Slack.',
              staleAfterSeconds: 0,
            })
            .then(() => 'Posted to Slack');

    return {
      status: digest,
      newSignals: rows.length,
      icpFit: rows.filter((r) => r.is_icp).length,
      engagement: fitCount('engagement'),
      profileViews: fitCount('profile_view'),
      brandMentions: fitCount('brand_mention'),
      competitorComplaints: fitCount('competitor_complaint'),
      problemQuestions: fitCount('problem_question'),
      swipeLabelsUsed: examples.length,
      icpRulesUsed: rules.length,
      signals,
    };
  },
  {
    description:
      'Daily: find ICP buyers on X and LinkedIn who engage with our posts, view our profiles, mention our brand, complain about a competitor, or ask about a problem we solve; judge ICP fit and post a Slack digest.',
    billing: { maxCreditsPerRun: 3 },
    cron: { schedule: '0 8 * * *', timezone: 'America/New_York', input: {} },
  },
);
