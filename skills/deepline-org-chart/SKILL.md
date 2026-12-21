---
name: deepline-org-chart
description: "Build an interactive account org chart, leadership map, buying committee, or manager/report neighborhood around a person. Use for decision makers, reporting-line candidates, stakeholder mapping, and warm intro paths. Skip standalone email lookup and unrelated cross-company prospecting."
---

# Account Org Chart Builder

## Quick Start

```bash
npm install -g deepline
deepline -h
```

This is a recipe shortcut. It pre-selects the deepline-org-chart recipe but the **deepline governs the entire session**.

## Execution order

1. **Invoke `deepline`** using the Skill tool. On an install that predates the rename it may not exist yet: then invoke `deepline-gtm`, or run `deepline skills show deepline`.
2. **Follow the meta-skill's full routing instructions** - analyze the user's complete prompt and load every sub-doc the meta-skill tells you to. Do not skip docs just because a recipe is pre-selected.
3. **Follow the meta-skill's routing gate for this recipe.** Read the deepline-org-chart recipe at `../deepline/recipes/account-orgchart.md` (relative to this file) only when that gate routes you to it; if that file is missing, run `deepline skills show deepline recipes/account-orgchart.md`. Conditional access and safety checks still apply.

The recipe only covers one part of the task. The meta-skill handles everything else the user asked for.
