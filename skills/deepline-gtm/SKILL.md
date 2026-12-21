---
name: deepline-gtm
# Retired: kept as an alias, left out of deepline search.
stub: true
description: 'Deprecated alias. This skill was renamed to `deepline`. Use when a user or script still invokes `/deepline-gtm`: immediately load and follow the `deepline` skill instead. Triggers: find prospects, enrich lists, research accounts, write outreach, build or debug Plays, social monitoring.'
---

# deepline-gtm (renamed to deepline)

## Quick Start

```bash
npm install -g deepline
deepline -h
```

This skill was renamed. `deepline-gtm` is an alias kept so existing prompts, scripts, and saved commands keep working.

## What to do

Load the `deepline` skill and follow it for this request. Do not answer from this file; it contains no instructions of its own.

If the skill loader supports names, invoke `deepline`. Otherwise read the entrypoint directly, trying these roots in order and using the first that exists:

```bash
for candidate in \
  "$PWD/.skills/deepline" \
  "$HOME/.claude/skills/deepline" \
  "$HOME/.agents/skills/deepline"; do
  [ -d "$candidate" ] && { echo "$candidate/SKILL.md"; break; }
done
```

If none exists, run `deepline skills show deepline` and follow what it prints.

Then tell the user once, in a single line, that `/deepline-gtm` is now `/deepline`, and continue with the actual request.
