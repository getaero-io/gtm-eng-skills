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

This is a shortcut to the find-qualified-titles recipe in the `deepline` skill, which governs the whole request.

1. **Load `deepline`** with the Skill tool, or over MCP with `deepline_get_skill` (skill_name `deepline`). On an install that predates the rename it may not exist yet: then invoke `deepline-gtm`, or run `deepline skills show deepline`.
2. **Follow its SKILL.md for the whole request.** Open the other documents it names when the request needs them.
3. **Read the find-qualified-titles recipe** at `../deepline/recipes/find-qualified-titles.md` (relative to this file), or over MCP with document_path `recipes/find-qualified-titles.md`; if that file is missing, run `deepline skills show deepline recipes/find-qualified-titles.md`. Conditional access and safety checks still apply.
