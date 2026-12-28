# Copy on the page and in chat

Every word on the page and in chat is read by someone deciding whether to trust a number. Write so that they understand it on the first read.

## The test for every line

1. **Would a busy founder get it on one read, without knowing how it was made?** If not, rewrite it.
2. **Does it say what the number means for them, not how the engine got it?** Lead with the finding. The method is one clause at most.
3. **Is every word one they would use?** Say "sampled companies", "likely", "about". Never "check", "spec", "pool", "CI", "conditional", "funnel", "estimate_overlap", or a file or check id such as `plg-saas`.
4. **Can it lose a third of its words?** Cut "Estimated from a sample:", "passed the check", "Note that", "Please".

## Patterns

| Thing                                                          | Write                                                                                                                                                                                             | Not                                                                                                               |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| An estimated row                                               | "54 of 367 sampled companies are venture-backed · likely 9,000–16,000"                                                                                                                            | "Estimated from a sample: 54 of 367 sampled companies passed the check (venture-backed). 95% range 8,992–15,558." |
| An estimate measured within another                            | "12 of the 54 venture-backed ones are product-led SaaS · likely 600–7,500"                                                                                                                        | "12 of 54 sampled companies that passed Venture-backed (estimated) passed."                                       |
| Why two estimates were measured together (behind an info icon) | "Product-led SaaS is more common among venture-backed companies (21% vs 9% in software), so both were checked on the same companies. Counted separately, you'd see about 1,700 instead of 2,641." | "btw · these two estimates overlap…"                                                                              |
| A suggested exclusion                                          | "Staffing agencies & recruiters · removes about 1,800"                                                                                                                                            | "Not a buyer −18"                                                                                                 |
| The headline                                                   | "~2,641" with "likely 1,100–6,700" beside it                                                                                                                                                      | an "Approximate" pill                                                                                             |
| Claude's evidence                                              | "Claude's reasoning: …"                                                                                                                                                                           | "Claude's guess", "Set by Claude"                                                                                 |

## Rules

- **Numbers:** a range rounds to 2 significant figures ("9,000–16,000"), and an exact count keeps every digit. Use "~" for a single approximate number and "likely" for a range. Never write "95%".
- **Sentence case, no exclamation marks, no "successfully".** Use contractions.
- **One idea per line.** A row's note is one line; anything longer goes behind an info icon.
- **The quiet things stay quiet.** Context the user doesn't need to act on goes behind an ⓘ: method details, overlap, caveats. It's never a literal "btw" or a banner.
- **Name things by what they are.** Use "Staffing agencies & recruiters", not an internal kind; "Venture-backed", not `vc`.
- **Chat follows the same rules:** a 2–3 line TL;DR, then one question with buttons.
- **Flag labels** finish the sentence "In your TAM, but …": "Acquired", "Maybe a remote team", "Maybe the wrong company record". Never a question ("Right company?") and never "In your TAM" itself; the page adds that.
- **A button that moves to the next step names where it goes** ("Use these filters · Next: spot-check →"), and when cards or samples sit above it, it says what it applies to. "Looks good" under a sample account was read as rating the sample.
