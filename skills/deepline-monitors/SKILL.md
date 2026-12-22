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

This is a shortcut to the deepline-monitors recipe in the `deepline` skill, which governs the whole request.

1. **Load `deepline`** with the Skill tool, or over MCP with `deepline_get_skill` (skill_name `deepline`). On an install that predates the rename it may not exist yet: then invoke `deepline-gtm`, or run `deepline skills show deepline`.
2. **Follow its SKILL.md for the whole request.** Open the other documents it names when the request needs them.
3. **Read the deepline-monitors recipe** at `../deepline/recipes/deepline-monitors.md` (relative to this file), or over MCP with document_path `recipes/deepline-monitors.md`; if that file is missing, run `deepline skills show deepline recipes/deepline-monitors.md`. Conditional access and safety checks still apply.
