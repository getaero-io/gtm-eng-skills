---
name: portfolio-prospecting
description: "Find companies backed by a specific investor or accelerator, then find contacts and build personalized outbound."
---

# Portfolio/VC Prospecting

## Quick Start

```bash
npm install -g deepline
deepline -h
```

This is a shortcut to the portfolio-prospecting recipe in the `deepline` skill, which governs the whole request.

1. **Load `deepline`** with the Skill tool, or over MCP with `deepline_get_skill` (skill_name `deepline`). On an install that predates the rename it may not exist yet: then invoke `deepline-gtm`, or run `deepline skills show deepline`.
2. **Follow its SKILL.md for the whole request.** Open the other documents it names when the request needs them.
3. **Read the portfolio-prospecting recipe** at `../deepline/recipes/portfolio-prospecting.md` (relative to this file), or over MCP with document_path `recipes/portfolio-prospecting.md`; if that file is missing, run `deepline skills show deepline recipes/portfolio-prospecting.md`. Conditional access and safety checks still apply.
