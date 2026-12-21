---
name: find-qualified-titles
description: "Use when finding real role-holders at known company domains from an ICP, especially prompts like 'find all job titles at these companies', 'find qualified titles', 'find RevOps or marketing-ops buyers', or when exact title discovery should precede paid people search."
---

# Find Qualified Titles

## Quick Start

```bash
npm install -g deepline
deepline -h
```

This is a recipe shortcut. It pre-selects the find-qualified-titles recipe but the **deepline governs the entire session**.

## Execution order

1. **Invoke `deepline`** using the Skill tool. On an install that predates the rename it may not exist yet: then invoke `deepline-gtm`, or run `deepline skills show deepline`.
2. **Follow the meta-skill's full routing instructions** - analyze the user's complete prompt and load every sub-doc the meta-skill tells you to. Do not skip docs just because a recipe is pre-selected.
3. **Follow the meta-skill's routing gate for this recipe.** Read the find-qualified-titles recipe at `../deepline/recipes/find-qualified-titles.md` (relative to this file) only when that gate routes you to it; if that file is missing, run `deepline skills show deepline recipes/find-qualified-titles.md`. Conditional access and safety checks still apply.

The recipe only covers one part of the task. The meta-skill handles everything else the user asked for.
