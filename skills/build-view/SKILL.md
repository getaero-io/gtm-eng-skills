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

This is a shortcut to the build-view recipe in the `deepline` skill, which governs the whole request.

1. **Load `deepline`** with the Skill tool, or over MCP with `deepline_get_skill` (skill_name `deepline`). On an install that predates the rename it may not exist yet: then invoke `deepline-gtm`, or run `deepline skills show deepline`.
2. **Follow its SKILL.md for the whole request.** Open the other documents it names when the request needs them.
3. **Read the build-view recipe** at `../deepline/recipes/build-view.md` (relative to this file), or over MCP with document_path `recipes/build-view.md`; if that file is missing, run `deepline skills show deepline recipes/build-view.md`. Conditional access and safety checks still apply.
