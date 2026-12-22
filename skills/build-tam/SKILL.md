---
name: build-tam
description: "Build a Total Addressable Market list: size the audience, source companies from ICP filters, then find contacts at those companies at scale."
---

# Build a TAM List

## Quick Start

```bash
npm install -g deepline
deepline -h
```

This is a shortcut to the build-tam recipe in the `deepline` skill, which governs the whole request.

1. **Load `deepline`** with the Skill tool, or over MCP with `deepline_get_skill` (skill_name `deepline`). On an install that predates the rename it may not exist yet: then invoke `deepline-gtm`, or run `deepline skills show deepline`.
2. **Follow its SKILL.md for the whole request.** Open the other documents it names when the request needs them.
3. **Read the build-tam recipe** at `../deepline/recipes/build-tam.md` (relative to this file), or over MCP with document_path `recipes/build-tam.md`; if that file is missing, run `deepline skills show deepline recipes/build-tam.md`. Conditional access and safety checks still apply.
