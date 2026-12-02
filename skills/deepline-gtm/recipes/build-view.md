---
name: build-view
description: 'Share results or keep a recurring report through a view: a fixed URL on views.deepline.com that shows what a Play returns, with every run kept as a version. Use when results go to other people, inside or outside the org, or for a report or dashboard opened again over time. Not for a one-off look.'
---

# Build and Share a View

Use this for requests like "share this with my team", "send the results to
the client", "a weekly pipeline dashboard", "give me a link I can send",
"turn this into a report we update every Monday", or "an account brief I can
share before the meeting".

## What a view is

A view is a page at a fixed URL, `https://views.deepline.com/<id>`, that
shows what one Play returns. It sits halfway between an artifact and a
dashboard:

- **Like an artifact,** it has one stable URL that people save, bookmark and
  pass around. The URL never changes and never shows another view.
- **Like a dashboard,** the Play generates it. Running the Play again (by
  hand, on a schedule or with Refresh in the view) adds a new run, and the view
  shows the newest one. Every earlier run stays one click away in the view's
  run picker. To change what the page shows or how it looks, change the Play.

**Use a view whenever results go to someone else**, including people outside
the user's Deepline org. Do not hand off a local HTML file, a screenshot, a
pasted table or a third-party page builder for that: a view keeps the data
next to the Play that made it, stays current, and controls who can open it.
A CSV export is still the right answer when the user wants the rows
themselves.

## When not to use a view

Make a view for **sharing** (results go to anyone besides the user) or
**recurring reporting** (a report or dashboard the user will open again or
keep current). Anything else is a one-off look: answer in chat, deliver a
CSV, or use your own artifacts or canvas, and make no view. "Show me",
"summarize" or "give me a quick brief" for the user alone is a one-off look.
When a one-off result might be shared later, offer a view in the closing
**Next:** line; do not create one unasked. A view nobody opens is clutter in
the user's workspace.

One view per purpose, not per run: a view already keeps every run of its
Play. **A view, and every share link to it, shows every run of its Play for
every input**, not just runs of its saved input. Two views of one Play show
the same runs. So use one Play per audience you share with: never share a
view of a Play that also runs for another client or account.

## Steps

Read `deepline views --help` and `deepline views create --help` first. Views
are a rollout: if the server answers `views_not_enabled`, tell the user and
deliver the result another way.

1. **Decide what the reader needs.** Name the reader and the decision the
   page serves ("the AE decides which accounts to call this week"). Pick the
   few numbers and rows that answer it. A view is read, not explored: lead
   with the answer.

2. **Put the subject first in the Play's input.** The view's run picker labels
   each run by the Play's **first non-empty string input**, so make that the
   subject a reader picks a run by: the account name, domain, segment, team or
   week. Numbers and booleans are skipped, so a `limit` or a flag never names
   a run. A list or object input counts as its preview text ("acme.com +2
   items"), so put it after the subject.

   ```ts
   export default async function (input: {
     account: string;          // labels the run: "Acme Corp"
     domain?: string;
     limit?: number;
   }) { ... }
   ```

3. **Get the data with an ordinary Play.** Build or reuse the Play that does
   the work, following the main skill (search, describe, pilot, then run).
   Check the data on a real run before you design the page around it.

4. **Return the page as HTML.** The Play's whole return value is the HTML
   descriptor, at the top level:

   ```ts
   return { type: 'html', content: html };
   ```

   A plain string is never rendered as HTML (it shows as text, or as
   Markdown when it reads like Markdown), and an HTML descriptor nested
   inside another field does not become the page. Without a descriptor
   the view still renders: lists of records as tables, flat values as tiles
   and `{ type: 'markdown', content }` as Markdown. That is fine for a quick
   internal look; use HTML for anything you share.

5. **Write the page in this format.** One self-contained document, built by a
   function in the Play from the run's own data:

   - `<!doctype html>`, `<meta charset="utf-8">`, a viewport meta and a
     `<title>`. The `<title>` and the first `<h1>` are the subject, the same
     value as the first string input (`Acme Corp — account brief`).
   - Order: header (subject, one-line summary, when the data was gathered and
     from where), then the key numbers, then the main table or sections, then
     sources and caveats. Link each claim to its evidence URL.
   - All CSS inline in a `<style>` block. Define colors as CSS variables and
     redefine them under `@media (prefers-color-scheme: dark)`. Make it read
     at phone width with no horizontal page scroll; wrap wide tables in a
     scrolling container.
   - **Escape every value** you insert (`&`, `<`, `>`, `"`, `'`). Data comes
     from providers and the web; never insert it as raw markup.
   - The page runs in a sandbox with no cookies or storage: `localStorage`
     throws, so do not depend on it. Scripts and `https:` requests work. Links
     to other sites ask the reader before leaving. Keep scripts to small
     touches (sorting, filtering, tabs); the Play, not the page, does the work.
   - Never put secrets, API keys or internal IDs in the page. A view may become
     public, and then every run's output is public.

6. **Add buttons only for members.** To let a signed-in member who may
   refresh the view (`deepline views permissions --help`) start another Play
   from the page, declare it beside the content and point a button at it:

   ```ts
   return {
     type: 'html',
     content: html, // contains <button data-deepline-action="enrich">Find contacts</button>
     actions: [{ id: 'enrich', type: 'run_play', play: 'company-contacts', input: { domain } }],
   };
   ```

   A click opens a launch form where a member reviews the input and cost
   first. Public visitors and share-link holders never see buttons work.

7. **Check, run once, read the page.** `deepline plays check <file>`, then run
   it with `--json-out <path>`, write `content` to an `.html` file in the
   working directory and read it as the reader would. Fix wording, empty
   states and escaping before you publish. Then `deepline plays publish
   <file>`: a view shows runs of a Play saved in this workspace (or a
   `prebuilt/<name>`). Never create a view to preview a change; a view made
   by mistake is removed with `deepline views delete <id>`.

8. **Reuse a view before creating one.** Run `deepline views list` first.
   If a view already serves this purpose (same Play, or the same report for
   the same audience), update and republish its Play and run
   `deepline views refresh <id>`: the URL people already have stays the
   same. Otherwise create it:

   ```bash
   deepline views create --name "Acme Corp account brief" --play account-brief --input '{"account":"Acme Corp","domain":"acme.com"}'
   deepline views refresh <id>    # runs the Play with the saved input
   ```

   The command prints the view's URL (`url` with `--json`). Show it to the
   user as soon as the view exists, copied exactly; never build it from the
   id. For a reused view, read it with `deepline views get <id>`.

   `--input` is the input Refresh starts the Play with. Every run of the
   Play appears in the view, including runs started outside it, so a view
   created after runs already exist shows them at once.

9. **Share it with the narrowest access that works.** Check with the user
   before widening access or emailing anyone.

   | Who needs it | Do this |
   | --- | --- |
   | The user's workspace | A view in a named workspace opens for that workspace. A view in the default workspace starts open to the whole org; narrow it with `deepline views set-access <id> workspace`. |
   | Everyone in the org | `deepline views set-access <id> org` |
   | Specific people, including outside the org | `deepline views links create <id> --expires 7d [--email a@b.com]` |
   | Anyone with the URL, or an iframe embed | `deepline views set-access <id> public [--embed-origin https://site.com]` |

   Prefer a share link over `public` for people outside the org: it expires,
   can be revoked, and opens only this view. Its URL prints once (`URL
   (shown once)`): give it to the user in full right away, as the link to
   send, since it cannot be shown again. An embed prints its own Embed URL;
   give that too. `--email` sends from Deepline, so only add the addresses the user
   named. Making a view public publishes the output of **every** run of its
   Play, past and future; say so and get a clear yes first.

10. **Keep it current.** For a recurring report, schedule the Play
    (`config.cron`); each scheduled run refreshes the view by itself. To
    change the page, edit and republish the Play; the URL stays the same.

## Report

Every reply that creates, reuses or refreshes a view shows its URL; the
user should never have to ask for it. In the final message, put the view
link first, in bold: **Open the view**, linked to the exact printed URL, then
who can open it (workspace, org, share link with its expiry, or public), then
any share link to send, then the run link and any CSV.

```bash
deepline views --help
deepline views list
deepline views runs <id>
deepline views links list <id>
```
