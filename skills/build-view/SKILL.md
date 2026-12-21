---
name: build-view
description: "Share results or keep a recurring report through a view: a fixed URL on views.deepline.com that shows what a Play returns, with every run kept as a version. Use when results go to other people, inside or outside the org, or for a report or dashboard opened again over time. Not for a one-off look."
---

# Build and Share a View

## Quick Start

```bash
npm install -g deepline
deepline -h
```

This is a recipe shortcut. It pre-selects the build-view recipe but the **deepline governs the entire session**.

## Execution order

1. **Invoke `deepline`** using the Skill tool. On an install that predates the rename it may not exist yet: then invoke `deepline-gtm`, or run `deepline skills show deepline`.
2. **Follow the meta-skill's full routing instructions** - analyze the user's complete prompt and load every sub-doc the meta-skill tells you to. Do not skip docs just because a recipe is pre-selected.
3. **Follow the meta-skill's routing gate for this recipe.** Read the build-view recipe at `../deepline/recipes/build-view.md` (relative to this file) only when that gate routes you to it; if that file is missing, run `deepline skills show deepline recipes/build-view.md`. Conditional access and safety checks still apply.

The recipe only covers one part of the task. The meta-skill handles everything else the user asked for.
