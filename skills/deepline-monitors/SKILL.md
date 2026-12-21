---
name: deepline-monitors
description: "Deepline Monitors are provider event feeds (job posts, email replies, funding, intent) that stream into your warehouse and trigger plays."
---

# Deepline Monitors

## Quick Start

```bash
npm install -g deepline
deepline -h
```

This is a recipe shortcut. It pre-selects the deepline-monitors recipe but the **deepline governs the entire session**.

## Execution order

1. **Invoke `deepline`** using the Skill tool. On an install that predates the rename it may not exist yet: then invoke `deepline-gtm`, or run `deepline skills show deepline`.
2. **Follow the meta-skill's full routing instructions** - analyze the user's complete prompt and load every sub-doc the meta-skill tells you to. Do not skip docs just because a recipe is pre-selected.
3. **Follow the meta-skill's routing gate for this recipe.** Read the deepline-monitors recipe at `../deepline/recipes/deepline-monitors.md` (relative to this file) only when that gate routes you to it; if that file is missing, run `deepline skills show deepline recipes/deepline-monitors.md`. Conditional access and safety checks still apply.

The recipe only covers one part of the task. The meta-skill handles everything else the user asked for.
