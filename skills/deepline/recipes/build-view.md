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
   few numbers and rows that answer it. Lead with the answer: the page opens
   on it, and filters only narrow it.

2. **Name each run with existing inputs.** Choose one to three short,
   non-sensitive fields that distinguish runs for this audience. For a
   weekly account brief with report, account, week and limit inputs,
   show “Acme Corp · 2026-W51” by putting
   `{ representativeInputs: ['account', 'week'] }` in the third argument
   of `defineWorkflow`. Keep the other settings and the input contract.
   Use fields that survive the stored input summary, especially for large
   inputs. Avoid adding a dummy title.

   For a saved Play, inspect its settings first. When a label change is
   requested, update the Play setting without republishing. This affects
   every view of the Play. For a label-only change, stop after verifying
   the picker. Before a later publish, keep any explicit source binding
   in sync with the setting.

   ```bash
   deepline plays settings get account-brief --name representativeInputs
   deepline plays settings set account-brief --name representativeInputs --value account,week
   ```

   Deepline can pick fields at publish time. The picker uses their values
   in the configured order, skipping empty ones. If none are available it
   falls back to the first nonempty string in the stored input summary.
   If prior runs exist, check that their labels distinguish them before sharing.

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
     `<title>`. Use the chosen subject fields in the title and first `<h1>`,
     e.g. “Acme Corp · 2026-W51 — account brief”.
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
     to other sites ask the reader before leaving.
   - Never put secrets, API keys or internal IDs in the page. A view may become
     public, and then every run's output is public.

   Make it usable. The Play fetches and computes each record; the page only
   sorts, filters and totals the rows it was given.
   - **Tables:** every column sorts on a header click (numbers as numbers,
     blanks last), and a table over about 20 rows gets a search box. Readers
     look for their own rows; a table they cannot sort or search sends them
     to a spreadsheet.
   - **Charts:** hovering a bar or point shows its label and exact value, and
     two or more series get a legend. Use horizontal bars for long labels and
     one y-axis per chart: a second axis makes unrelated scales look related.
   - **Filters:** filter in the page over the rows the Play returned, so a
     change shows at once. A filter that needs a new run makes readers wait
     and spends credits. The Play's input decides what is loaded; change the
     saved input with `deepline views edit <id> --input '<json>'`. Give every
     box a visible label: placeholder text disappears once a box has a value,
     and readers then mistake a title filter for a name search. Add a reset,
     and say on the page when a filter reaches past the loaded rows.
   - **Data:** put the rows in one `<script type="application/json">` block
     written as `JSON.stringify(rows).replace(/</g, '\\u003c')`, so no value
     can close the block. Escape nothing else there; the page reads it with
     `JSON.parse` and draws values with `textContent`, never `innerHTML`.
     Check the page holds every row a reader can filter to (`deepline plays
--help --verbose` covers datasets too large for `materialize()`), and
     keep it to a few MB by sending only the fields the page shows.

6. **Add buttons only for members.** To let a signed-in member who may
   refresh the view (`deepline views permissions --help`) start another Play
   from the page, declare it beside the content and point a button at it:

   ```ts
   return {
     type: 'html',
     content: html, // contains <button data-deepline-action="enrich">Find contacts</button>
     actions: [
       {
         id: 'enrich',
         type: 'run_play',
         play: 'company-contacts',
         input: { domain },
       },
     ],
   };
   ```

   A click opens a launch form where a member reviews the input and cost
   first. Public visitors and share-link holders never see buttons work.

7. **Preview the returned page.** Check the Play first. For an authorized
   run, save the result to a fresh `--json-out` path. Check the exit code
   and receipt before opening it. A previous file can survive a failed
   command. Read `content` from the saved HTML descriptor.

   For an existing run, fetch its full result instead of paying for another
   run. The run overview wraps the descriptor under `result`.

   ```bash
   deepline runs get <run-id> --full --json result,resultState --out <new-path.json>
   ```

   Use a fresh path here too. Check the exit code and the run ID in the
   receipt before opening the file. Confirm the descriptor has `type: 'html'`
   and a string `content`. If the
   result is unavailable, inspect the run status before continuing. Write
   that string as UTF-8 to a local `.html` file and, when browser review is
   in scope, try the inputs, sorts and charts at desktop and phone widths.
   Fix wording, empty states and escaping before publishing. A view needs a
   saved Play in the workspace or a `prebuilt/<name>`. Avoid creating a view
   just to preview a change. Publish the checked Play if needed and authorized.

8. **Reuse a view before creating one.** Run `deepline views list` first.
   If a view already serves this purpose (same Play, or the same report for
   the same audience), keep the URL. For fresh data, an authorized
   `deepline views refresh <id>` runs the Play again. Otherwise, if there is
   no suitable view, create one:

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

   | Who needs it                               | Do this                                                                                                                                                                                                 |
   | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | The user's workspace                       | A view in a named workspace opens for that workspace. A view in the default workspace is open to the whole org (`org`), since that workspace is the whole org; `set-access workspace` is refused there. |
   | Everyone in the org                        | `deepline views set-access <id> org`                                                                                                                                                                    |
   | Specific people, including outside the org | `deepline views links create <id> --expires 7d [--email a@b.com]`                                                                                                                                       |
   | Anyone with the URL, or an iframe embed    | `deepline views set-access <id> public [--embed-origin https://site.com]`                                                                                                                               |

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
