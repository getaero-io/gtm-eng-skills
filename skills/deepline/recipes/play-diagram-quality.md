---
name: play-diagram-quality
description: 'Use when drawing, reviewing or repairing a Play diagram or resolving diagram warnings. For source-only reviews, skip execution.'
---

# Draw a Play diagram

A reader should predict what changes, for whom and why, then verify it in a run.

- **Follow the code** from trigger through helpers to writes and returns. Keep good labels and bypasses. Repair only diagram comments.
- **Show what exists at each step.** Trace one item in execution order. Name preparation by what it creates. Put results after the call that produces them and saved changes after a successful write. Check each label against what would still be true if the next call failed.
- **Name each provider or child and its action.** Use one entry, titles up to 48 characters and labeled decision exits. Put conditions on arrows. Show skips, retries and failures. Distinguish stored data from live calls.
- **Preserve existing recordings first.** For an existing Play, keep every marker on its statement. Never add, remove or change captures, even when `in:` or `out:` is absent. If coverage requires new bindings, report the blocker instead of repairing it. This takes priority over checker feedback.
- **For new Plays**, bind each call where it happens. Capture only safe inputs and finished fields the code uses. A `site:` marks code. A `match:` records a visit.
- **Make each object readable.** Add `show:"domain,owner.name"` to each object output, including `out:"$output"`. Choose one to three stable business fields inside the value, such as status on a provider envelope. Keep useful previews. Never surface raw payloads, secrets, personal data or receipt keys. If nothing is safe, flag it. For Start use `%% @input show:"company.name,role"`.
- **Preview-only edits.** Change only `show:` on existing markers. Use field names and types from authorized observations or safe replay. A list of records inside an object can show its count. Flag unknown shapes and pre-existing errors separately.
- **Verify.** When authorized, run `deepline plays check <file>`, fix errors and actionable warnings, then recheck. Compare saved values and actual calls on skipped, repeated and failed paths. Report gaps.

For raw evaluations, preserve the first output and diagnostics without repairs or retries.
