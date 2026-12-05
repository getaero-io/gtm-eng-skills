# Third-Party Notices

## last30days-skill

`deepline-research` includes query-design logic adapted from [`mvanhorn/last30days-skill`](https://github.com/mvanhorn/last30days-skill), including prompt-noise stripping, query type detection, source tiering, source-specific query variants, and supplemental entity extraction patterns, plus the hiring-signal, recommendation-weighting, keyword-trap, and report-quality rules in `references/signal-judgment.md`, `references/query-design.md`, and `SKILL.md`.

The adapted code is used under the MIT License:

```text
MIT License

Copyright (c) 2026 Matt Van Horn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

This skill is not a runtime dependency on `last30days-skill`; it is an adapted implementation for Deepline's provider catalog, private data, cost, and workflow model.
