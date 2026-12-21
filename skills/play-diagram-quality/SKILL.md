---
name: play-diagram-quality
description: "Draw or repair a Play diagram, trace decisions and child calls, or resolve diagram issues in plays check. For a source review, work from the supplied files."
---

# Draw a Play diagram people can inspect

## Quick Start

```bash
npm install -g deepline
deepline -h
```

This is a recipe shortcut. It pre-selects the play-diagram-quality recipe but the **deepline governs the entire session**.

## Execution order

1. **Invoke `deepline`** using the Skill tool. On an install that predates the rename it may not exist yet: then invoke `deepline-gtm`, or run `deepline skills show deepline`.
2. **Follow the meta-skill's full routing instructions** - analyze the user's complete prompt and load every sub-doc the meta-skill tells you to. Do not skip docs just because a recipe is pre-selected.
3. **Follow the meta-skill's routing gate for this recipe.** Read the play-diagram-quality recipe at `../deepline/recipes/play-diagram-quality.md` (relative to this file) only when that gate routes you to it; if that file is missing, run `deepline skills show deepline recipes/play-diagram-quality.md`. Conditional access and safety checks still apply.

The recipe only covers one part of the task. The meta-skill handles everything else the user asked for.
