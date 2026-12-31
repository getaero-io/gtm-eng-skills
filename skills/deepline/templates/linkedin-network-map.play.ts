/** @mermaid
flowchart TD
  %% @input show:"company,domain,function"
  search[Search the roster for leaders and their team] --> leaders
  leaders[Keep the senior people in the function] --> card
  subgraph leader ["For each leader"]
    card[Read their LinkedIn profile]
  end
  card --> team[Add the people around them]
  team --> activity[Take everyone on the map]
  activity --> profile
  subgraph person ["For each person"]
    profile[Confirm they still work there] --> posts[Get their posts]
    posts --> engagers[See who liked or commented]
    engagers --> given[See what they liked and commented on]
  end
  given --> score[Score engagement in each direction]
  score --> missed[Take two-way contacts the search missed]
  missed --> look
  subgraph contact ["For each two-way contact"]
    look[Check whether they work there]
  end
  look --> done[Return leaders, colleagues and their ties]
*/
/* eslint-disable @typescript-eslint/no-explicit-any -- LinkedIn responses are untyped; every field is read defensively. */
import deepline from 'deepline';

// Finds a company's decision makers in one function, reads who engages with whom
// on LinkedIn, and returns the two-way and one-way ties. scripts/linkedin_network_map.py turns the
// result into the two-screen page: decision makers, then the paths up to each one.

export const config = {
  name: 'linkedin-network-map',
  description:
    'Map the warm paths to a company’s decision makers from two-way LinkedIn engagement between colleagues.',
  billing: { maxUsdPerRun: 10 },
};

type Input = {
  /** Company name as it appears on LinkedIn. */
  company: string;
  domain: string;
  /** The company's LinkedIn page. Many companies can't be found by domain alone. */
  companyLinkedin?: string;
  /** The team to map, in plain words, e.g. "Security". */
  function: string;
  /** Up to 5 boolean title filters each, e.g. "VP Security OR Head Security". */
  leaderTitleFilters: string[];
  teamTitleFilters: string[];
  /** Neighboring teams that often engage with these leaders. */
  nearbyTitleFilters?: string[];
  /** Words that mark a title as part of this function. */
  functionKeywords: string[];
  /** Other names the company uses on LinkedIn. */
  companyAliases?: string[];
  /** LinkedIn handles that must be on the map as leaders, whatever their title. */
  leaderIds?: string[];
  /** LinkedIn handles to leave out, e.g. your own. */
  excludeIds?: string[];
  maxLeaders?: number;
  maxTeam?: number;
  lookbackDays?: number;
  postsPerPerson?: number;
  /** Colleagues the roster search missed, found through their engagement. */
  maxMissedLookups?: number;
};

type Rec = Record<string, any>;
type Kind = 'commented' | 'mentioned' | 'reposted' | 'reacted';
type Hit = {
  from: string;
  fromUrl: string;
  fromName: string;
  fromHeadline: string;
  to: string;
  toUrl: string;
  toName: string;
  toHeadline: string;
  kind: Kind;
  post: string;
};

const WEIGHTS: Record<Kind, number> = {
  commented: 3,
  mentioned: 3,
  reposted: 2,
  reacted: 1,
};
const TWO_WAY_BONUS = 3;
const DAY = 86_400;
const POST_PAGES = 12;
const GIVEN_PAGES = 40;
/** Most missed colleagues to add, strongest ties first, so the map stays readable. */
const MAX_ADDED = 20;
const ENGAGER_PAGES = 20;
const NOT_A_JOB =
  /\b(advis[eo]r|advisory|board|investor|limited partner|angel|mentor|ambassador|alum(ni|nus|na)?|former|ex)\b/i;
const NOT_THE_TEAM =
  /recruit|assistant|\bintern\b|talent|counsel|\bboard\b|investor|advisor/gi;

const rec = (v: unknown): Rec => (v && typeof v === 'object' ? (v as Rec) : {});
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const slugOf = (url: unknown) =>
  (
    String(url ?? '').match(/linkedin\.com\/in\/([^/?#]+)/i)?.[1] ?? ''
  ).toLowerCase();
const fullName = (p: Rec) =>
  [p.firstName ?? p.first_name, p.lastName ?? p.last_name]
    .filter(Boolean)
    .join(' ');

/** Seniority from the title alone: 0 manager or IC, 1 lead, 2 director, 3 head, 4 VP, 5 C-level. */
function band(title: string): number {
  const t = title
    .toLowerCase()
    .replace(/\b(founder|chief|c[a-z]o)[’']?s (associate|office)\b/g, '')
    .replace(/\b(product|process|system|service|data|control) owner\b/g, '');
  if (/chief of staff/.test(t)) return 2;
  const vp = /\b([se]?vp|vice president)\b/.test(t);
  if (
    /\b(chief|c[efomrptigscd]o|ciso|chro|founder|co-?founder|owner)\b/.test(
      t,
    ) ||
    (!vp && /\bpresident\b/.test(t))
  )
    return 5;
  if (vp) return 4;
  if (/\bhead\b|\b(senior|sr\.?) director\b/.test(t)) return 3;
  if (/\bdirector\b/.test(t)) return 2;
  return /\b(senior|sr\.?)\b.*\bmanager\b|\b(lead|leader|principal|staff)\b/.test(
    t,
  )
    ? 1
    : 0;
}

/** The smallest LinkedIn image at least `width` wide, so the page stays light. */
function image(
  picture: unknown,
  width: number,
  fallback: unknown = '',
): string {
  const fits = list(rec(picture).sizes)
    .filter((s) => s?.url && s.width >= width)
    .sort((a, b) => a.width - b.width);
  return String(fits[0]?.url || rec(picture).url || fallback || '');
}

function rosterRows(result: any): Rec[] {
  const r = rec(result?.response);
  for (const v of [r.persons, r.people, r.output?.persons, r.output?.people])
    if (Array.isArray(v))
      return v.map((p) => ({
        name: fullName(p),
        title: String(p.title ?? ''),
        linkedin_url: String(p.linkedin_url ?? ''),
      }));
  return [];
}

/** Reads every page until the list ends, `maxPages` is reached, or `stop` says the rest is too old. */
async function pages(
  getPage: (extra: Rec) => Promise<any>,
  maxPages: number,
  stop: (rows: any[]) => boolean = () => false,
): Promise<any[]> {
  const all: any[] = [];
  let token: string | undefined;
  let previousFirst = '';
  for (let page = 1; page <= maxPages; page++) {
    const res = await getPage(
      page === 1 ? {} : { page, ...(token ? { paginationToken: token } : {}) },
    );
    const body = rec(res?.response);
    const rows = list(body.elements);
    const paging = rec(body.pagination);
    const first = JSON.stringify(rows[0] ?? '').slice(0, 300);
    if (!rows.length || first === previousFirst) break;
    previousFirst = first;
    all.push(...rows);
    token = paging.paginationToken || undefined;
    // A page can be a row short without being the last, so trust the page count when there is one.
    const last = paging.totalPages
      ? page >= Number(paging.totalPages)
      : rows.length < Number(paging.pageSize || 0);
    if (stop(rows) || (!token && last)) break;
  }
  return all;
}

function mentions(attributes: unknown) {
  return list(attributes)
    .filter((a) => a?.type === 'PROFILE_MENTION' && a?.profile?.id)
    .map((a) => ({
      id: String(a.profile.id),
      name: fullName(a.profile),
      url: String(a.profile.linkedinUrl ?? ''),
    }));
}

function atCompany(x: Rec, names: string[]) {
  const name = String(x?.companyName ?? '')
    .toLowerCase()
    .trim();
  return (
    names.includes(name) ||
    names.includes(name.replace(/[,.]? (inc|ai|labs|llc|ltd)\.?$/i, '').trim())
  );
}
const isOpen = (x: Rec) => /present/i.test(rec(x?.endDate).text ?? '');

/** Their open job at the company, or null. A headline that says "ex-" beats a job they forgot to close. */
function jobHere(profile: Rec, names: string[]) {
  const said = new RegExp(
    `\\b(ex|prev(ious(ly)?)?|former(ly)?)\\b[^|]*\\b(${names.map(escapeRe).join('|')})\\b`,
    'i',
  );
  if (said.test(String(profile.headline ?? ''))) return null;
  const open = [
    ...list(profile.currentPosition),
    ...list(profile.experience).filter(isOpen),
  ];
  const job = open.find(
    (x) => atCompany(x, names) && !NOT_A_JOB.test(x.position ?? ''),
  );
  if (!job) return null;
  return {
    title: String(job.position ?? '').trim(),
    since: String(rec(job.startDate).text ?? ''),
  };
}

/** What the page and the scoring need from a LinkedIn profile. */
function slim(e: Rec, names: string[]) {
  const job = e.id ? jobHere(e, names) : null;
  const before = list(e.experience).find(
    (x) => x?.companyName && !isOpen(x) && !atCompany(x, names),
  );
  return {
    pid: String(e.id ?? ''),
    slug: String(e.publicIdentifier ?? '').toLowerCase(),
    name: fullName(e),
    headline: String(e.headline ?? ''),
    works: Boolean(job),
    title: job?.title ?? '',
    since: job?.since ?? '',
    location: String(rec(e.location).linkedinText ?? ''),
    previous: before
      ? `${before.position ?? ''} at ${before.companyName}`.trim()
      : '',
    about: String(e.about ?? '')
      .trim()
      .slice(0, 400),
    photo: image(e.profilePicture, 200, e.photo),
    banner: image(e.coverPicture, 800),
    alsoViewed: list(e.moreProfiles)
      .map((m) => ({
        id: String(m?.publicIdentifier ?? '').toLowerCase(),
        name: fullName(rec(m)),
        title: String(m?.position ?? m?.headline ?? ''),
      }))
      .filter((m) => m.id),
  };
}

export default async function (input: Input) {
  const maxLeaders = input.maxLeaders ?? 10;
  const maxTeam = input.maxTeam ?? 30;
  const lookbackDays = input.lookbackDays ?? 365;
  const postsPerPerson = input.postsPerPerson ?? 100;
  const maxMissed = input.maxMissedLookups ?? 100;
  const names = [input.company, ...(input.companyAliases ?? [])].map((n) =>
    n.toLowerCase().trim(),
  );
  const keywords = input.functionKeywords.map((k) => k.toLowerCase());
  const matches = (title: string) =>
    keywords.filter((k) => title.toLowerCase().includes(k)).length;
  // A legal or talent team is made of the very titles other maps leave out.
  const offTeam = (title: string) =>
    (title.toLowerCase().match(NOT_THE_TEAM) ?? []).some(
      (word) => !keywords.some((k) => k.includes(word) || word.includes(k)),
    );
  const skip = new Set((input.excludeIds ?? []).map((id) => id.toLowerCase()));
  const now = await deepline.step('clock', async () => Date.now());
  const cutoff = now - lookbackDays * DAY * 1000;
  const recent = (at: unknown) =>
    !at ||
    Number.isNaN(Date.parse(String(at))) ||
    Date.parse(String(at)) >= cutoff;

  const readCard = (result: unknown) =>
    slim(rec(rec(rec(result).response).element), names);
  const roster = async (tag: string, filters: string[], page = 1) => {
    if (!filters.length) return [] as Rec[];
    // @mermaid-node search in:"input.domain,input.companyLinkedin,page,filters,tag" out:"rosterPeople"
    const rosterPeople = await deepline.tools
      .execute({
        id: 'roster_search',
        tool: 'search_contact',
        input: {
          domain: input.domain,
          ...(input.companyLinkedin
            ? { company_linkedin: input.companyLinkedin }
            : {}),
          page_size: 100,
          page_number: page,
          title_filters: filters
            .slice(0, 5)
            .map((filter, i) => ({ name: `${tag}_${i + 1}`, filter })),
        },
        description: 'Search the company roster by job title.',
        staleAfterSeconds: DAY,
      })
      .then(rosterRows);
    return rosterPeople;
  };

  const [leaderRows, teamRows, nearbyRows] = await Promise.all([
    roster('leader', input.leaderTitleFilters),
    Promise.all(
      [1, 2, 3].map((page) => roster('team', input.teamTitleFilters, page)),
    ).then((p) => p.flat()),
    roster('nearby', input.nearbyTitleFilters ?? []),
  ]);
  const found = { leaderRows, teamRows, nearbyRows };

  const leaderList = await deepline.step('pick_leaders', async () => {
    const named = [
      ...new Set((input.leaderIds ?? []).map((id) => id.toLowerCase())),
    ].map((id) => ({ id, name: '', title: '' }));
    const seen = new Set(named.map((p) => p.id));
    const ranked = found.leaderRows
      .map((p) => ({
        id: slugOf(p.linkedin_url),
        name: String(p.name),
        title: String(p.title),
      }))
      .filter(
        (p) =>
          p.id &&
          !skip.has(p.id) &&
          !offTeam(p.title) &&
          band(p.title) >= 2 &&
          (band(p.title) >= 4 || matches(p.title) > 0) &&
          !seen.has(p.id) &&
          seen.add(p.id),
      )
      .sort(
        (a, b) =>
          Number(band(b.title) >= 4) - Number(band(a.title) >= 4) ||
          matches(b.title) - matches(a.title) ||
          band(b.title) - band(a.title) ||
          a.name.localeCompare(b.name),
      );
    return [...named, ...ranked].slice(0, Math.max(maxLeaders, named.length));
  });
  if (!leaderList.length)
    throw new Error(
      `No ${input.function} leaders found at ${input.domain}. Add companyLinkedin (the company's LinkedIn page), or widen leaderTitleFilters.`,
    );

  // @mermaid-node leaders type:"dataset" in:"leaderList" out:"leaderProfiles"
  const leaderProfiles = await deepline
    .dataset('leaders', leaderList)
    .withColumn('profile', async (row) => {
      // @mermaid-node card out:"leaderCard" show:"name,title,works"
      const leaderCard = await deepline.tools
        .execute({
          id: 'card_profile',
          tool: 'harvestapi_get_profile',
          input: { url: `https://www.linkedin.com/in/${row.id}` },
          description: 'Read the LinkedIn profile.',
          staleAfterSeconds: DAY,
        })
        .then(readCard);
      return leaderCard;
    })
    .run({
      key: 'id',
      description: 'Read each leader’s LinkedIn profile.',
      undrawnColumns: ['profile'],
    });
  const known: Record<string, ReturnType<typeof slim>> = {};
  for await (const r of leaderProfiles) known[r.id] = r.profile;

  // @mermaid-node team in:"found,leaderProfiles" out:"people"
  const people = await deepline.step('pick_team', async () => {
    const taken = new Set([...leaderList.map((p) => p.id), ...skip]);
    const names_ = new RegExp(`\\b(${names.map(escapeRe).join('|')})\\b`, 'i');
    const viewed = leaderList.flatMap((l) =>
      (known[l.id]?.alsoViewed ?? []).filter((m) => names_.test(m.title)),
    );
    const add = (rows: Rec[], nearby: boolean) =>
      rows
        .map((p) => ({
          id: String(p.id ?? slugOf(p.linkedin_url)),
          name: String(p.name ?? ''),
          title: String(p.title ?? ''),
          nearby,
        }))
        .filter(
          (p) =>
            p.id && !taken.has(p.id) && !offTeam(p.title) && taken.add(p.id),
        );
    // Same-function people first, then the more senior ones: they are the likely middle steps of a path.
    const fit = (p: Rec) =>
      matches(p.title) * 2 + Math.min(band(p.title), 2) * 0.5;
    const rank = (rows: Rec[]) =>
      rows.sort((a, b) => fit(b) - fit(a) || a.name.localeCompare(b.name));
    const team = rank(
      add([...found.teamRows, ...viewed, ...found.leaderRows], false),
    );
    const nearby = rank(add(found.nearbyRows, true));
    const nearbyShare = Math.min(nearby.length, Math.round(maxTeam * 0.2));
    const picked = [
      ...team.slice(0, maxTeam - nearbyShare),
      ...nearby.slice(0, nearbyShare),
    ];
    for (const p of [...team, ...nearby])
      if (picked.length < maxTeam && !picked.includes(p)) picked.push(p);
    return [
      ...leaderList.map((p) => ({ ...p, leader: true })),
      ...picked.map((p) => ({
        id: p.id as string,
        name: p.name as string,
        title: p.title as string,
        leader: false,
      })),
    ];
  });

  // @mermaid-node activity type:"dataset" in:"people" out:"read"
  const read = await deepline
    .dataset('activity', people)
    .withColumn('profile', async (row) => {
      if (known[row.id]) return { ...known[row.id]!, alsoViewed: [] };
      // @mermaid-node profile out:"personCard" show:"name,title,works"
      const personCard = await deepline.tools
        .execute({
          id: 'profile_profile',
          tool: 'harvestapi_get_profile',
          input: { url: `https://www.linkedin.com/in/${row.id}` },
          description: 'Read the LinkedIn profile.',
          staleAfterSeconds: DAY,
        })
        .then(readCard);
      return { ...personCard, alsoViewed: [] };
    })
    // @mermaid-node posts out:"posts"
    .withColumn('posts', async (row) => {
      if (!row.profile.works) return [];
      const rows = await pages(
        (extra) =>
          deepline.tools.execute({
            id: 'posts',
            tool: 'harvestapi_get_profile_posts',
            input: { profileId: row.profile.pid, ...extra },
            description: 'Get this person’s posts.',
            staleAfterSeconds: 30 * DAY,
          }),
        POST_PAGES,
        (els) => els.every((p) => !recent(rec(p.postedAt).date) && !p.isPinned),
      );
      return rows
        .filter((p) => p.linkedinUrl && recent(rec(p.postedAt).date))
        .map((p) => {
          const author = rec(p.author);
          return {
            url: String(p.linkedinUrl),
            authorId: author.type === 'profile' ? String(author.id ?? '') : '',
            authorName: String(author.name ?? ''),
            authorUrl: String(author.linkedinUrl ?? ''),
            mine:
              String(author.id ?? '') === row.profile.pid ||
              list(p.collaborators).some(
                (c) => String(c?.id ?? '') === row.profile.pid,
              ),
            mentions: mentions(p.contentAttributes),
          };
        });
    })
    // @mermaid-node engagers out:"engagers"
    .withColumn('engagers', async (row) => {
      const me = row.profile;
      const url = `https://www.linkedin.com/in/${row.id}`;
      const toMe = {
        to: me.pid,
        toUrl: url,
        toName: me.name,
        toHeadline: me.headline,
      };
      const fromMe = {
        from: me.pid,
        fromUrl: url,
        fromName: me.name,
        fromHeadline: me.headline,
      };
      const hits: Hit[] = [];
      const own = row.posts.filter((p) => p.mine).slice(0, postsPerPerson);
      await Promise.all(
        own.map(async (post) => {
          const [reactions, comments] = await Promise.all([
            pages(
              (extra) =>
                deepline.tools.execute({
                  id: 'post_reactions',
                  tool: 'harvestapi_get_post_reactions',
                  input: { post: post.url, ...extra },
                  description: 'See who liked this post.',
                  staleAfterSeconds: 30 * DAY,
                }),
              ENGAGER_PAGES,
            ),
            pages(
              (extra) =>
                deepline.tools.execute({
                  id: 'post_comments',
                  tool: 'harvestapi_get_post_comments',
                  input: { post: post.url, ...extra },
                  description: 'See who commented on this post.',
                  staleAfterSeconds: 30 * DAY,
                }),
              ENGAGER_PAGES,
            ),
          ]);
          for (const [rows, kind] of [
            [reactions, 'reacted'],
            [comments, 'commented'],
          ] as const)
            for (const r of rows) {
              const a = rec(r.actor);
              if (a.id)
                hits.push({
                  from: String(a.id),
                  fromUrl: String(a.linkedinUrl ?? ''),
                  fromName: String(a.name ?? ''),
                  fromHeadline: String(a.position ?? ''),
                  ...toMe,
                  kind,
                  post: post.url,
                });
            }
        }),
      );
      for (const post of row.posts) {
        if (post.mine)
          for (const m of post.mentions)
            hits.push({
              ...fromMe,
              to: m.id,
              toUrl: m.url,
              toName: m.name,
              toHeadline: '',
              kind: 'mentioned',
              post: post.url,
            });
        else if (post.authorId)
          hits.push({
            ...fromMe,
            to: post.authorId,
            toUrl: post.authorUrl,
            toName: post.authorName,
            toHeadline: '',
            kind: 'reposted',
            post: post.url,
          });
      }
      return hits;
    })
    // @mermaid-node given out:"given"
    .withColumn('given', async (row) => {
      const me = row.profile;
      if (!me.works) return [];
      const old = (els: any[]) => els.every((x) => !recent(x.createdAt));
      const [likes, comments] = await Promise.all([
        pages(
          (extra) =>
            deepline.tools.execute({
              id: 'profile_reactions',
              tool: 'harvestapi_get_profile_reactions',
              input: { profileId: me.pid, ...extra },
              description: 'See what this person liked.',
              staleAfterSeconds: 30 * DAY,
            }),
          GIVEN_PAGES,
          old,
        ),
        pages(
          (extra) =>
            deepline.tools.execute({
              id: 'profile_comments',
              tool: 'harvestapi_get_profile_comments',
              input: { profileId: me.pid, ...extra },
              description: 'See what this person commented on.',
              staleAfterSeconds: 30 * DAY,
            }),
          GIVEN_PAGES,
          old,
        ),
      ]);
      const hits: Hit[] = [];
      const add = (to: Rec, kind: Kind, post: unknown) =>
        hits.push({
          from: me.pid,
          fromUrl: `https://www.linkedin.com/in/${row.id}`,
          fromName: me.name,
          fromHeadline: me.headline,
          to: String(to.id),
          toUrl: String(to.linkedinUrl ?? to.url ?? ''),
          toName: String(to.name ?? ''),
          toHeadline: String(to.info ?? ''),
          kind,
          post: String(post ?? ''),
        });
      for (const r of likes) {
        const author = rec(rec(r.post).author);
        // A like on a comment names the post's author, not the comment's, so it says nothing about who was liked.
        if (/comment/i.test(String(r.action ?? '')) || !recent(r.createdAt))
          continue;
        if (author.type === 'profile' && author.id)
          add(author, 'reacted', rec(r.post).linkedinUrl);
      }
      for (const c of comments) {
        if (!recent(c.createdAt)) continue;
        const author = rec(rec(c.post).author);
        const post = rec(c.post).linkedinUrl ?? c.linkedinUrl;
        if (author.type === 'profile' && author.id)
          add(author, 'commented', post);
        for (const m of mentions(c.commentaryAttributes))
          add(m, 'mentioned', post);
      }
      return hits;
    })
    .run({
      key: 'id',
      description: 'Read each person’s job and LinkedIn activity.',
      undrawnColumns: ['profile'],
    });

  // @mermaid-node score in:"read" out:"graph" show:"interactions,oneWay,candidatesFound"
  const graph = await deepline.step('score', async () => {
    const rows: any[] = [];
    for await (const r of read) rows.push(r);
    if (rows.length !== people.length)
      throw new Error(
        `Read ${rows.length} of ${people.length} people. Look for the cause in this run (spend cap, credits or a provider error) before running again.`,
      );
    const byPid = new Map<string, string>();
    const bySlug = new Map<string, string>();
    for (const r of rows) {
      if (r.profile.pid) byPid.set(r.profile.pid, r.id);
      if (r.profile.slug) bySlug.set(r.profile.slug, r.id);
      bySlug.set(r.id, r.id);
    }
    const inside = (pid: string, url: string) =>
      byPid.get(pid) ?? bySlug.get(slugOf(url)) ?? null;
    const counted = new Set<string>();
    const points = new Map<string, number>();
    const others = new Map<string, Rec>();
    const addPoints = (from: string, to: string, kind: Kind) =>
      points.set(
        `${from}>${to}`,
        (points.get(`${from}>${to}`) ?? 0) + WEIGHTS[kind],
      );
    for (const r of rows)
      for (const h of [...r.engagers, ...r.given] as Hit[]) {
        // One like, comment, repost or mention per person per post, however many times it was read.
        const key = `${h.from}|${h.to}|${h.kind}|${h.post}`;
        if (h.from === h.to || counted.has(key)) continue;
        counted.add(key);
        const from = inside(h.from, h.fromUrl);
        const to = inside(h.to, h.toUrl);
        if (!from && !to) continue;
        addPoints(from ?? h.from, to ?? h.to, h.kind);
        if (from && to) continue;
        const pid = from ? h.to : h.from;
        const o = others.get(pid) ?? { pid, name: '', headline: '', url: '' };
        o.name ||= from ? h.toName : h.fromName;
        o.headline ||= from ? h.toHeadline : h.fromHeadline;
        if (!o.url || /\/in\/aco/i.test(o.url))
          o.url = (from ? h.toUrl : h.fromUrl) || o.url;
        others.set(pid, o);
      }
    const pairs: { a: string; b: string; aToB: number; bToA: number }[] = [];
    let oneWay = 0;
    for (const [key, aToB] of points) {
      const [a, b] = key.split('>') as [string, string];
      const bToA = points.get(`${b}>${a}`) ?? 0;
      if (!bToA) oneWay++;
      else if (a < b) pairs.push({ a, b, aToB, bToA });
    }
    const named = new RegExp(`\\b(${names.map(escapeRe).join('|')})\\b`, 'i');
    // Only someone with a two-way tie can be on a path, so nobody else is worth a paid lookup.
    const candidates = [...others.values()]
      .map((o) => {
        const ties = pairs.filter((p) => p.a === o.pid || p.b === o.pid);
        return {
          pid: String(o.pid),
          url: String(o.url),
          name: String(o.name),
          named: named.test(o.headline),
          ties: ties.length,
          points: ties.reduce((s, p) => s + p.aToB + p.bToA, 0),
        };
      })
      .filter((o) => o.ties && !skip.has(slugOf(o.url)))
      .sort(
        (a, b) =>
          Number(b.named) - Number(a.named) ||
          b.ties - a.ties ||
          b.points - a.points,
      );
    // One-way ties show on the network, never on a path. Keep only those between people who can be on the map.
    const onMap = new Set([
      ...rows.map((r) => String(r.id)),
      ...candidates.slice(0, maxMissed).map((c) => c.pid),
    ]);
    const oneWayTies: { from: string; to: string; points: number }[] = [];
    for (const [key, value] of points) {
      const [from, to] = key.split('>') as [string, string];
      if (onMap.has(from) && onMap.has(to) && !points.has(`${to}>${from}`))
        oneWayTies.push({ from, to, points: value });
    }
    return {
      people: rows.map((r) => ({
        id: r.id as string,
        leader: Boolean(r.leader),
        listedTitle: r.title as string,
        profile: r.profile as ReturnType<typeof slim>,
      })),
      pairs,
      oneWay,
      oneWayTies,
      interactions: counted.size,
      candidates: candidates.slice(0, maxMissed),
      candidatesFound: candidates.length,
    };
  });

  // @mermaid-node missed type:"dataset" in:"graph.candidates" out:"missedProfiles"
  const missedProfiles = await deepline
    .dataset('missed_colleagues', graph.candidates)
    .withColumn('profile', async (row) => {
      // @mermaid-node look out:"contactCard" show:"name,title,works"
      const contactCard = await deepline.tools
        .execute({
          id: 'look_profile',
          tool: 'harvestapi_get_profile',
          input: { profileId: row.pid },
          description: 'Read the LinkedIn profile.',
          staleAfterSeconds: DAY,
        })
        .then(readCard);
      return { ...contactCard, alsoViewed: [] };
    })
    .run({
      key: 'pid',
      description: 'Check whether each engaged person works at the company.',
      undrawnColumns: ['profile'],
    });

  // @mermaid-node done in:"graph,missedProfiles" out:"$output" show:"status,people,pairs"
  return await deepline.step('result', async () => {
    const all = graph.people.map((p) => ({
      id: p.id,
      tie: p.id,
      leader: p.leader,
      listedTitle: p.listedTitle,
      ...p.profile,
    }));
    const checked = new Map<string, ReturnType<typeof slim>>();
    for await (const r of missedProfiles) checked.set(r.pid, r.profile);
    const added = graph.candidates
      .map((c) => ({ pid: c.pid, profile: checked.get(c.pid) }))
      .filter(
        (c) =>
          c.profile?.works &&
          !skip.has(c.profile.slug) &&
          !offTeam(c.profile.title),
      )
      .slice(0, MAX_ADDED);
    for (const { pid, profile } of added)
      if (profile)
        all.push({
          id: profile.slug || pid,
          tie: pid,
          leader: false,
          listedTitle: '',
          ...profile,
        });
    const working = all.filter((p) => p.works);
    const idOf = new Map(working.map((p) => [p.tie, p.id]));
    const pairs = graph.pairs
      .filter((p) => idOf.has(p.a) && idOf.has(p.b))
      .map((p) => ({
        a: idOf.get(p.a)!,
        b: idOf.get(p.b)!,
        aToB: p.aToB,
        bToA: p.bToA,
        strength: p.aToB + p.bToA + TWO_WAY_BONUS,
      }))
      .sort((x, y) => y.strength - x.strength);
    const oneWay = graph.oneWayTies
      .filter((t) => idOf.has(t.from) && idOf.has(t.to))
      .map((t) => ({
        from: idOf.get(t.from)!,
        to: idOf.get(t.to)!,
        points: t.points,
      }))
      .sort((x, y) => y.points - x.points);
    const leaders = working.filter((p) => p.leader).length;
    return {
      status: `${leaders} decision makers and ${working.length - leaders} colleagues at ${input.company}, with ${pairs.length} two-way and ${oneWay.length} one-way ties`,
      company: input.company,
      domain: input.domain,
      function: input.function,
      checkedAt: new Date(now).toISOString().slice(0, 10),
      lookbackDays,
      interactionsRead: graph.interactions,
      noLongerThere: all.length - working.length,
      possibleColleaguesNotChecked:
        graph.candidatesFound - graph.candidates.length,
      people: working.map((p) => {
        const title = p.title || p.listedTitle || p.headline;
        return {
          id: p.id,
          name: p.name,
          title,
          band: band(title),
          leader: p.leader,
          url: `https://www.linkedin.com/in/${p.id}`,
          photo: p.photo,
          ...(p.leader
            ? {
                banner: p.banner,
                location: p.location,
                since: p.since,
                previous: p.previous,
                about: p.about.slice(0, 220),
              }
            : {}),
        };
      }),
      pairs,
      oneWay,
    };
  });
}
