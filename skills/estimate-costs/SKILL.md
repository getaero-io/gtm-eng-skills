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

This is a shortcut to the estimate-costs recipe in the `deepline` skill, which governs the whole request.

1. **Load `deepline`** with the Skill tool, or over MCP with `deepline_get_skill` (skill_name `deepline`). On an install that predates the rename it may not exist yet: then invoke `deepline-gtm`, or run `deepline skills show deepline`.
2. **Follow its SKILL.md for the whole request.** Open the other documents it names when the request needs them.
3. **Read the estimate-costs recipe** at `../deepline/recipes/estimate-costs.md` (relative to this file), or over MCP with document_path `recipes/estimate-costs.md`; if that file is missing, run `deepline skills show deepline recipes/estimate-costs.md`. Conditional access and safety checks still apply.
