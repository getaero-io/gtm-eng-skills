---
name: estimate-costs
description: "Estimate what GTM work costs on Deepline, compare it with another vendor, or check a cost table someone sent. Use for \"what would 1,000 emails cost\", \"how much for 500 phone numbers\", \"budget for this list\", \"which plan do we need\", \"is Deepline cheaper than X\", a competitor quote or plan, or a pricing table. Prices every step the work performs, per usable result, at the rate the customer pays, as a range with its assumptions. For Clay tables and workflows, use the Clay conversion recipe."
---

# Estimate Costs

## Quick Start

```bash
npm install -g deepline
deepline -h
```

This is a recipe shortcut. It pre-selects the estimate-costs recipe but the **deepline governs the entire session**.

## Execution order

1. **Invoke `deepline`** using the Skill tool. On an install that predates the rename it may not exist yet: then invoke `deepline-gtm`, or run `deepline skills show deepline`.
2. **Follow the meta-skill's full routing instructions** - analyze the user's complete prompt and load every sub-doc the meta-skill tells you to. Do not skip docs just because a recipe is pre-selected.
3. **Follow the meta-skill's routing gate for this recipe.** Read the estimate-costs recipe at `../deepline/recipes/estimate-costs.md` (relative to this file) only when that gate routes you to it; if that file is missing, run `deepline skills show deepline recipes/estimate-costs.md`. Conditional access and safety checks still apply.

The recipe only covers one part of the task. The meta-skill handles everything else the user asked for.
