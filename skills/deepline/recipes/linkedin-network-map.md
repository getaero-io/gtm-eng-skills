# Map a LinkedIn network

An org chart shows who reports to whom. Engagement shows who pays attention to whom. This reads who likes, comments on, mentions and reposts whom, and draws one of two maps:

- **One person:** everyone around them on LinkedIn, at any company, and who engages back. You don't need to be connected to them.
- **One team at a company:** its decision makers, and the strongest route up to each one through colleagues.

You (the agent) run everything. The person only looks and clicks. Use the page templates as they are: their layout, copy and colors are finished. Never redesign it, rewrite it or build your own.

In the commands, `SKILL` is the installed `deepline` skill folder, usually `~/.claude/skills/deepline` or `~/.agents/skills/deepline`, and `RUN` is a new folder in the user's project. Keep results in `RUN`, never in `SKILL`.

If you are reading this on the web, or a file below is missing from `SKILL`, download all five and use that folder as `SKILL`:

```bash
for f in templates/linkedin-person-network.play.ts templates/linkedin-person-network.html \
  templates/linkedin-network-map.play.ts templates/linkedin-network-map.html scripts/linkedin_network_map.py; do
  curl -fsS --create-dirs -o "SKILL/$f" "https://code.deepline.com/.well-known/skills/deepline/$f"
done
```

## 1. Pick the map

People ask for this loosely. Work out what they mean and go:

| They want                                                                                             | Map                                                                                                                              |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| One person's network: "map Ana's network", "who does Ana engage with", "do we engage with each other" | **One person**                                                                                                                   |
| Several people's networks                                                                             | **One person**, one run and one page each                                                                                        |
| A company, or the leaders of a team there                                                             | **Company.** Map the team the user sells to. Ask for the team only if nothing they said implies it                               |
| A way in to a named person: "who can get me to Ana"                                                   | **Company.** Look up Ana's company and team, map that team, and put Ana's LinkedIn handle (the part after `/in/`) in `leaderIds` |
| People at different companies                                                                         | **Company**, one run per company, then all of them on one page                                                                   |

Say the limit that applies before you spend:

- A person map shows who is directly around them. It doesn't show how those people connect to each other.
- Everyone on a company map works at that company. It doesn't show ties between companies.

Then check `deepline auth status` and `deepline billing balance`.

## Map one person

You need the person's LinkedIn profile URL. If the user gave a name, find the profile and confirm it's the right person before you spend.

It reads the last 365 days: the person's newest 50 posts with who liked and commented on them, and everything they liked, commented on, mentioned or reposted. LinkedIn reads are \$0.003 a page, so with these defaults lookups can't pass about \$1.80, plus a small charge for running the Play. Most people post far less and cost less. Say that in one line, then run without waiting unless the user set a lower limit. If the balance is under \$2, tell the user first and offer `maxPosts: 15`, which keeps lookups under about \$0.75.

```bash
deepline plays check SKILL/templates/linkedin-person-network.play.ts
deepline run SKILL/templates/linkedin-person-network.play.ts --input '{"person":"https://www.linkedin.com/in/their-handle"}' --timeout 0
deepline runs get <run-id> --full --out RUN/result.json
python3 -I SKILL/scripts/linkedin_network_map.py RUN/result.json --out RUN/page/index.html
```

`deepline run` prints a run ID at once. Check it with `deepline runs get <run-id>` until it completes before you save the result. If it fails, read its error and tell the user what it cost before running again.

Then go to [Show it](#show-it). For this map, tell the user who has the strongest two-way tie, and anyone who gives far more than they get. If the user is on the map, say how many times each engaged the other. If nobody engages both ways, say so.

To also show how to reach someone at a company, run the company map next.

## Map a team at a company

Write `RUN/input.json`. This is a made-up example for a security product:

```json
{
  "company": "Northwind",
  "domain": "northwind.example",
  "companyLinkedin": "https://www.linkedin.com/company/northwind-example",
  "function": "Security",
  "leaderTitleFilters": [
    "Chief Information Security Officer OR CISO OR Chief Security Officer",
    "VP Security OR Vice President Security OR VP Information Security",
    "Head Security OR Director Security OR Senior Director Security"
  ],
  "teamTitleFilters": [
    "Security Engineer OR Security Manager OR Application Security OR Cloud Security",
    "GRC OR Compliance OR Security Operations OR Detection"
  ],
  "nearbyTitleFilters": [
    "Site Reliability OR DevOps OR Platform Engineering OR IT Manager"
  ],
  "functionKeywords": ["security", "ciso", "grc", "compliance", "detection"]
}
```

- `companyLinkedin` is the company's LinkedIn page. Look it up and always include it: for many companies the domain alone finds nobody.
- `company` is the name on LinkedIn job entries. Add `companyAliases` when people also write it another way. A wrong name makes everyone look like they left.
- Each filter list takes up to 5 filters. Write them for the team's real titles.
- `functionKeywords` decides whether a director or head belongs to the team. VPs and C-level pass on the title filter alone, so keep those filters specific.
- At a company under about 100 people, include the founders in `leaderTitleFilters` and use broad `teamTitleFilters`.
- Put the user's own LinkedIn handle in `excludeIds` if they ever worked there.
- People in `leaderIds` stay on the map whatever their title. Paths only climb, so a manager or individual contributor will usually show none; tell the user that before you spend.
- To map a legal, talent or recruiting team, include words such as "counsel" or "talent" in `functionKeywords`. Other maps leave those titles out.

### Run it (paid: say the cost first)

The roster search is free. Plan on \$1 to \$5 with the default 10 leaders and 30 colleagues over the last 365 days. That is an estimate from a few test maps, not a price: the cost depends on how many people are on the map and how much they post, and teams that post a lot, such as marketing, can cost more. The Play stops making paid lookups at \$10, and a run that hits that limit returns no map. Say the estimate in one line, then run without waiting unless the user set a lower limit or the total for several companies could pass \$10.

**If the balance is below the top of the estimate, stop and tell the user before running.** A new account's free credit usually covers only a small map: set `maxLeaders` to 5, `maxTeam` to 12 and `maxMissedLookups` to 25, which cost \$1.18 and \$2.26 in two tests. Offer that or a top-up. A run that runs out of credit waits for hours instead of failing, so if it says it is waiting for credits, tell the user and stop checking.

```bash
deepline plays check SKILL/templates/linkedin-network-map.play.ts
deepline run SKILL/templates/linkedin-network-map.play.ts --input-file RUN/input.json --timeout 0
```

It takes about 3 to 6 minutes. The command prints a run ID at once. Check it with `deepline runs get <run-id>` until it completes, then save the whole result. Do not use `--json-out`, which can shorten it.

```bash
deepline runs get <run-id> --full --out RUN/result.json
```

The Play also looks up as many as 100 other people the team trades likes and comments with, best ties first, and adds up to 20 who work there. `possibleColleaguesNotChecked` in the result counts the rest; it is normal for that to be in the hundreds. Raise `maxMissedLookups` (\$0.005 each) only if the user wants more.

To spend less, lower `maxTeam`, `postsPerPerson` or `lookbackDays`. Less history means fewer paths.

If the run fails, read its error and fix that input. Before any second run, tell the user what the first one cost.

### Build the page

```bash
python3 -I SKILL/scripts/linkedin_network_map.py RUN/result.json --out RUN/page/index.html
```

It prints each decision maker with the number of people who lead to them. Pass several result files to put several companies on one page. Read the output before you share anything:

- **No decision makers, or fewer than 5 people in all:** the title filters or the company name are probably wrong. Fix the input and run again. At a company under about 30 people a short list can be right.
- **Decision makers but no paths:** they don't engage with colleagues on LinkedIn. Say so. Never loosen the two-way rule to fill the page.

## Show it

The page is one HTML file with the photos inside it. Clicks stay on the page, so nothing has to come back to you.

| You are                                                         | Do this                                                                                                                      |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Claude (Claude Code, Claude app) with the artifact tools        | Publish `RUN/page/index.html` as an artifact, icon `network`. It is private to the user. For later runs, update the same one |
| Codex, Cursor, or any agent with a shell on the user's computer | Open `RUN/page/index.html` in your built-in browser if you have one, and give the user the file's full path                  |
| A cloud agent whose files the user can't open                   | Attach the HTML file. If you can't, list the three strongest paths in chat                                                   |

The page shows real people's names, photos and activity. Never publish it to a public link or change who can see it unless the user asks.

For a company map, then tell the user, in two or three lines:

- who has the strongest path, written as names: "Start with Ana, then Ben, then Carla, the CISO";
- that clicking a decision maker shows their paths, clicking anyone on the paths shows only their route, and the Network tab shows everyone who engages with a colleague, one way or both, with a switch for two-way only;
- anything thin, such as a red line the page says is mostly one way.

## What the page claims

Both maps:

- **A line means engagement.** On a person map each arrow is one direction, with its count. On a company map's paths, a line means both people engaged with each other's posts. Its Network tab also shows one-way engagement, with an arrow for each direction. It does not mean they are friends, or that one reports to the other. Say "engages with", never "knows" or "reports to".
- **Missing people:** someone who rarely uses LinkedIn won't appear. No line is not proof of no relationship.
- **Points** rank the ties: comment or mention 3, repost 2, like 1, plus 3 for being mutual.

Company maps only:

- **Position** comes from the job title alone. A path only climbs.
- **Red** is the strongest line across each level, yellow the next, blue the rest.
- **Everyone shown** has a current job at the company on their LinkedIn profile, checked during the run. Advisors, investors and people who left are out.

## Next steps, only if asked

- **Contact details:** run `prebuilt/person-to-email-batch` for the first person on the chosen paths. Quote it first.
- **Outreach:** draft a message to the first person on a path with the outreach copy guide. Never say you saw who they like or comment on. Sending needs the user's approval.
