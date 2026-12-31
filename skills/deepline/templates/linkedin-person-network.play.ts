/** @mermaid
flowchart TD
  %% @input show:"person"
  profile[Look up the person] --> posts
  posts[Get their posts] --> own
  own[Take the posts they wrote] --> engagers
  subgraph post ["For each of their posts"]
    engagers[See who liked or commented]
  end
  engagers --> liked[See what they liked]
  liked --> commented[See what they commented on]
  commented --> count[Count engagement in each direction]
  count --> done[Return the people around them]
*/
import deepline from 'deepline';

// Reads who one person engages with on LinkedIn, and who engages back.
// scripts/linkedin_network_map.py turns the result into the page.

export const config = {
  name: 'linkedin-person-network',
  description:
    'Map one person’s LinkedIn network from likes, comments, mentions and reposts in both directions.',
  billing: { maxUsdPerRun: 10 },
};

type Input = {
  /** The person's LinkedIn profile URL. */
  person: string;
  lookbackDays?: number;
  /** Their newest posts to check for likes and comments. */
  maxPosts?: number;
};

type Rec = Record<string, unknown>;
type Kind = 'commented' | 'mentioned' | 'reposted' | 'reacted';
type Who = {
  id: string;
  name: string;
  url: string;
  headline: string;
  photo: string;
};
type Hit = {
  /** True when the mapped person did the engaging. */
  gave: boolean;
  who: Who;
  kind: Kind;
  post: string;
  at: string;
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
/** Pages of likes, and of comments, read on one post. Keeps a viral post from using the budget. */
const ENGAGER_PAGES = 5;
const MAX_PEOPLE = 200;

const rec = (v: unknown): Rec => (v && typeof v === 'object' ? (v as Rec) : {});
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(rec) : []);
const text = (v: unknown) => String(v ?? '');
const fullName = (p: Rec) =>
  [p.firstName, p.lastName].filter(Boolean).join(' ');

/** What this Play uses from one page of LinkedIn results. */
type Page<T> = { rows: T[]; next: string; last: boolean };

function readPage<T>(result: unknown, read: (row: Rec) => T): Page<T> {
  const body = rec(rec(result).response);
  const rows = list(body.elements);
  const paging = rec(body.pagination);
  return {
    rows: rows.map(read),
    next: text(paging.paginationToken),
    // A page can be a row short without being the last, so trust the page count when there is one.
    last: paging.totalPages
      ? Number(paging.pageNumber) >= Number(paging.totalPages)
      : rows.length < Number(paging.pageSize || 0),
  };
}

/** Reads pages until the list ends or `stop` says the rest is too old. `more` means the page limit cut it short. */
async function pages<T>(
  getPage: (extra: Rec) => Promise<Page<T>>,
  maxPages: number,
  stop: (rows: T[]) => boolean = () => false,
): Promise<{ rows: T[]; more: boolean }> {
  const all: T[] = [];
  let token = '';
  let previousFirst = '';
  for (let page = 1; page <= maxPages; page++) {
    const { rows, next, last } = await getPage(
      page === 1 ? {} : { page, ...(token ? { paginationToken: token } : {}) },
    );
    const first = JSON.stringify(rows[0] ?? '');
    if (!rows.length || first === previousFirst)
      return { rows: all, more: false };
    previousFirst = first;
    all.push(...rows);
    token = next;
    if (stop(rows) || (!token && last)) return { rows: all, more: false };
  }
  return { rows: all, more: true };
}

const readActor = (a: Rec): Who => ({
  id: text(a.id),
  name: text(a.name),
  url: text(a.linkedinUrl),
  headline: text(a.position),
  photo: text(a.pictureUrl),
});
const readAuthor = (a: Rec): Who => ({
  id: text(a.id),
  name: text(a.name),
  url: text(a.linkedinUrl),
  headline: text(a.position ?? a.info),
  photo: text(rec(a.avatar).url),
});
const readMentions = (attributes: unknown): Who[] =>
  list(attributes)
    .filter((a) => a.type === 'PROFILE_MENTION' && rec(a.profile).id)
    .map((a) => ({
      id: text(rec(a.profile).id),
      name: fullName(rec(a.profile)),
      url: text(rec(a.profile).linkedinUrl),
      headline: '',
      photo: '',
    }));
const readProfile = (result: unknown, url: string): Who => {
  const p = rec(rec(rec(result).response).element);
  return {
    id: text(p.id),
    name: fullName(p),
    url,
    headline: text(p.headline),
    photo: text(p.photo || rec(p.profilePicture).url),
  };
};
const readPost = (p: Rec) => ({
  url: text(p.linkedinUrl),
  at: text(rec(p.postedAt).date),
  pinned: Boolean(p.isPinned),
  author: readAuthor(rec(p.author)),
  byPerson: rec(p.author).type === 'profile',
  collaborators: list(p.collaborators).map((c) => text(c.id)),
  mentions: readMentions(p.contentAttributes),
});
/** Something this person liked or commented on. */
const readGiven = (r: Rec) => ({
  // The run record shows this name; `to` is nested too deep for it.
  toName: text(rec(rec(r.post).author).name),
  to: readAuthor(rec(rec(r.post).author)),
  toPerson: rec(rec(r.post).author).type === 'profile',
  // A like on a comment names the post's author, not the comment's, so it says nothing about who was liked.
  onComment: /comment/i.test(text(r.action)),
  post: text(rec(r.post).linkedinUrl ?? r.linkedinUrl),
  at: text(r.createdAt),
  mentions: readMentions(r.commentaryAttributes),
});
const readEngager = (r: Rec) => ({
  who: readActor(rec(r.actor)),
  at: text(r.createdAt),
});

export default async function (input: Input) {
  const lookbackDays = input.lookbackDays ?? 365;
  const maxPosts = input.maxPosts ?? 50;
  const handle = input.person.match(/linkedin\.com\/in\/([^/?#]+)/i)?.[1];
  if (!handle)
    throw new Error(
      'person must be a LinkedIn profile URL, such as https://www.linkedin.com/in/their-name',
    );
  const url = `https://www.linkedin.com/in/${handle}`;
  const now = await deepline.step('clock', async () => Date.now());
  const cutoff = now - lookbackDays * DAY * 1000;
  const recent = (at: string) =>
    Number.isNaN(Date.parse(at)) || Date.parse(at) >= cutoff;

  // @mermaid-node profile in:"input.person" out:"me" show:"name,headline"
  const me = readProfile(
    await deepline.tools.execute({
      id: 'me',
      tool: 'harvestapi_get_profile',
      input: { url },
      description: 'Look up who this person is.',
      staleAfterSeconds: DAY,
    }),
    url,
  );
  if (!me.id) throw new Error(`No LinkedIn profile found at ${url}`);

  const postPages = await pages(
    async (extra) => {
      // @mermaid-node posts in:"me,extra" out:"postsFound" show:"rows"
      const postsFound = readPage(
        await deepline.tools.execute({
          id: 'postsFound',
          tool: 'harvestapi_get_profile_posts',
          input: { profileId: me.id, ...extra },
          description: 'Get this person’s posts.',
          staleAfterSeconds: 30 * DAY,
        }),
        readPost,
      );
      return postsFound;
    },
    POST_PAGES,
    (rows) => rows.every((p) => !recent(p.at) && !p.pinned),
  );
  const posts = postPages.rows
    .filter((p) => p.url && recent(p.at))
    .map((p) => ({
      ...p,
      mine: p.author.id === me.id || p.collaborators.includes(me.id),
    }));
  const mine = [
    ...new Map(posts.filter((p) => p.mine).map((p) => [p.url, p])).values(),
  ];
  const checked = mine.slice(0, maxPosts);

  // @mermaid-node own type:"dataset" in:"checked" out:"engaged"
  const engaged = await deepline
    .dataset(
      'their_posts',
      checked.map(({ url: post, at }) => ({ post, at })),
    )
    // @mermaid-node engagers out:"engagers"
    .withColumn('engagers', async (row) => {
      const [reactions, comments] = await Promise.all([
        pages(
          async (extra) =>
            readPage(
              await deepline.tools.execute({
                id: 'post_reactions',
                tool: 'harvestapi_get_post_reactions',
                input: { post: row.post, ...extra },
                description: 'See who liked this post.',
                staleAfterSeconds: 30 * DAY,
              }),
              readEngager,
            ),
          ENGAGER_PAGES,
        ),
        pages(
          async (extra) =>
            readPage(
              await deepline.tools.execute({
                id: 'post_comments',
                tool: 'harvestapi_get_post_comments',
                input: { post: row.post, ...extra },
                description: 'See who commented on this post.',
                staleAfterSeconds: 30 * DAY,
              }),
              readEngager,
            ),
          ENGAGER_PAGES,
        ),
      ]);
      const hit = (r: ReturnType<typeof readEngager>, kind: Kind): Hit => ({
        gave: false,
        who: r.who,
        kind,
        post: row.post,
        at: r.at || row.at,
      });
      return {
        more: reactions.more || comments.more,
        hits: [
          ...reactions.rows.map((r) => hit(r, 'reacted')),
          ...comments.rows.map((r) => hit(r, 'commented')),
        ],
      };
    })
    .run({ key: 'post', description: 'See who engaged with each post.' });

  const old = (rows: { at: string }[]) => rows.every((r) => !recent(r.at));
  const [likes, comments] = await Promise.all([
    pages(
      async (extra) => {
        // @mermaid-node liked in:"me,extra" out:"likesFound" show:"rows"
        const likesFound = readPage(
          await deepline.tools.execute({
            id: 'likesFound',
            tool: 'harvestapi_get_profile_reactions',
            input: { profileId: me.id, ...extra },
            description: 'See what this person liked.',
            staleAfterSeconds: 30 * DAY,
          }),
          readGiven,
        );
        return likesFound;
      },
      GIVEN_PAGES,
      old,
    ),
    pages(
      async (extra) => {
        // @mermaid-node commented in:"me,extra" out:"commentsFound" show:"rows"
        const commentsFound = readPage(
          await deepline.tools.execute({
            id: 'commentsFound',
            tool: 'harvestapi_get_profile_comments',
            input: { profileId: me.id, ...extra },
            description: 'See what this person commented on.',
            staleAfterSeconds: 30 * DAY,
          }),
          readGiven,
        );
        return commentsFound;
      },
      GIVEN_PAGES,
      old,
    ),
  ]);

  // @mermaid-node count in:"engaged,likes,comments,posts" out:"network"
  const network = await deepline.step('count', async () => {
    const hits: Hit[] = [];
    let postsRead = 0;
    let postsCutShort = 0;
    for await (const row of engaged) {
      postsRead++;
      if (row.engagers.more) postsCutShort++;
      hits.push(...row.engagers.hits);
    }
    if (postsRead !== checked.length)
      throw new Error(
        `Read ${postsRead} of ${checked.length} posts. Look for the cause in this run (spend cap, credits or a provider error) before running again.`,
      );
    for (const p of posts) {
      if (p.mine)
        for (const who of p.mentions)
          hits.push({
            gave: true,
            who,
            kind: 'mentioned',
            post: p.url,
            at: p.at,
          });
      else if (p.byPerson)
        hits.push({
          gave: true,
          who: p.author,
          kind: 'reposted',
          post: p.url,
          at: p.at,
        });
    }
    for (const { to, toPerson, onComment, post, at } of likes.rows)
      if (toPerson && !onComment)
        hits.push({ gave: true, who: to, kind: 'reacted', post, at });
    for (const { to, toPerson, post, at, mentions } of comments.rows) {
      if (toPerson)
        hits.push({ gave: true, who: to, kind: 'commented', post, at });
      for (const who of mentions)
        hits.push({ gave: true, who, kind: 'mentioned', post, at });
    }

    const none = () => ({
      commented: 0,
      mentioned: 0,
      reposted: 0,
      reacted: 0,
    });
    const counted = new Set<string>();
    const around = new Map<
      string,
      Who & {
        gave: Record<Kind, number>;
        got: Record<Kind, number>;
        last: string;
      }
    >();
    for (const h of hits) {
      const { who } = h;
      // One like, comment, repost or mention per person per post, however often it was read.
      const key = `${h.gave}|${who.id}|${h.kind}|${h.post}`;
      if (!who.id || who.id === me.id || !recent(h.at) || counted.has(key))
        continue;
      if (/linkedin\.com\/(company|school|showcase)\//i.test(who.url)) continue;
      counted.add(key);
      const p = around.get(who.id) ?? {
        ...who,
        gave: none(),
        got: none(),
        last: '',
      };
      p.name ||= who.name;
      p.headline ||= who.headline;
      p.photo ||= who.photo;
      if (!p.url || (/\/in\/aco/i.test(p.url) && who.url)) p.url = who.url;
      (h.gave ? p.gave : p.got)[h.kind]++;
      if (h.at > p.last) p.last = h.at;
      around.set(who.id, p);
    }
    const points = (n: Record<Kind, number>) =>
      (Object.keys(WEIGHTS) as Kind[]).reduce(
        (s, k) => s + n[k] * WEIGHTS[k],
        0,
      );
    const people = [...around.values()]
      .map((p) => {
        const gave = points(p.gave);
        const got = points(p.got);
        const both = gave > 0 && got > 0;
        return {
          ...p,
          headline: p.headline.slice(0, 160),
          last: p.last.slice(0, 10),
          both,
          strength: gave + got + (both ? TWO_WAY_BONUS : 0),
        };
      })
      .sort(
        (a, b) =>
          Number(b.both) - Number(a.both) ||
          // A real back and forth beats a one-sided tie with the same total.
          b.strength - a.strength ||
          a.name.localeCompare(b.name),
      );
    const both = people.filter((p) => p.both).length;
    const onlyGave = people.filter((p) => !p.both && points(p.gave)).length;
    // Keep one-way ties from being pushed out by a long two-way list, and the other way around.
    const top = (keep: (p: (typeof people)[number]) => boolean, n: number) =>
      people.filter(keep).slice(0, n);
    return {
      interactionsRead: counted.size,
      postsRead,
      postsCutShort,
      counts: {
        both,
        onlyThem: people.length - both - onlyGave,
        onlyPerson: onlyGave,
      },
      people: [
        ...top((p) => p.both, MAX_PEOPLE),
        ...top((p) => !p.both && points(p.gave) > 0, 20),
        ...top((p) => !p.both && points(p.got) > 0, 20),
      ],
    };
  });

  // @mermaid-node done in:"network" out:"$output" show:"status,people"
  return {
    kind: 'person',
    status: `${me.name}: ${network.counts.both} people engage both ways, ${network.counts.onlyThem} only engage them, ${network.counts.onlyPerson} they only engage`,
    person: me,
    checkedAt: new Date(now).toISOString().slice(0, 10),
    lookbackDays,
    postsNotRead: mine.length - checked.length,
    historyCutShort: postPages.more || likes.more || comments.more,
    ...network,
  };
}
