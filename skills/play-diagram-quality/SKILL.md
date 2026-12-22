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

This is a shortcut to the play-diagram-quality recipe in the `deepline` skill, which governs the whole request.

1. **Load `deepline`** with the Skill tool, or over MCP with `deepline_get_skill` (skill_name `deepline`). On an install that predates the rename it may not exist yet: then invoke `deepline-gtm`, or run `deepline skills show deepline`.
2. **Follow its SKILL.md for the whole request.** Open the other documents it names when the request needs them.
3. **Read the play-diagram-quality recipe** at `../deepline/recipes/play-diagram-quality.md` (relative to this file), or over MCP with document_path `recipes/play-diagram-quality.md`; if that file is missing, run `deepline skills show deepline recipes/play-diagram-quality.md`. Conditional access and safety checks still apply.
