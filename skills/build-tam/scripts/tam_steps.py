"""TAM engine, part 3 of 3: misfit scan, starter list, competitors, page data, anchors and site logos (used by tam.py)."""
import csv
import datetime
import json
import math
import os
import re
import subprocess
import time

from tam_core import (
    Allowance, BANDS, BAND_BY_EC, BAND_BY_ID, BATCH_COLUMNS, COLS, COMPANY_KEY, COUNTRY_ISO, DeeplineError,
    FUNCTION_WORDS, PLATFORM_DOMAINS, PlanError, SHARED_HOSTS, THRESHOLD_USD, TOOL, active_filters, auto_label,
    band_span_label, catalog, category_cond, category_status, check_filters, compile_plan, cost, counts,
    counts_from_row, deepline_exe, estimated_filters, explain, filter_share, fmt_n, gate, group_batches,
    half_up, human_list, is_proposed_filter, lit, location_cond, normalize_domain, normalize_or_none,
    other_cond, other_name, over_threshold, parse_size_value, plain_label, pooled_share, round_to, rules_filter,
    run_batches, run_sql, run_tool, segment_split_columns, segments_of, size_cond, size_mapping, step_cond,
    title, validate
)
from tam_accounts import (
    DEFAULT_READER, account_key, bucket_sample, check_result, check_tools, download, estimate_overlap, fnv1a,
    get_path, icp_industries, pool_accounts, run_check, seeded_order, seq_state, size_label, spec_for_filter,
    standing_categories, stored_sample, to_example, usable_joint, verify
)

# ---------------------------------------------------------------- misfit-scan (exclusions found inside the TAM)
#
# Step 1 suggests exclusions from what is actually IN the current TAM, not from a generic list: a random sample of
# the TAM is judged against one line on what the seller sells, and the companies that plausibly wouldn't buy are
# grouped under plain names ("Staffing agencies & recruiters"). Claude turns a group into a category (refining
# suggested_rule), runs `preview-category --save`, and shows the category's one number (`removes`).

MISFIT_TOOL = "ai_inference"
MISFIT_MODEL = "openai/gpt-6-luna"  # the same cheap model as the card summaries
MISFIT_BATCH = 25
MISFIT_UNIT, MISFIT_UNIT_MAX = 0.001, 0.03   # per call: observed about $0.0001-0.0005 for 25 companies; max allowed
MISFIT_PRICE = "ai_inference (%s): about $0.001 per call of %d companies, plus one call to merge group names" % (
    MISFIT_MODEL, MISFIT_BATCH)
MISFIT_EXAMPLES = 5
# Group names that say what the judge thinks, not what the company is: never shown.
ABSTRACT_GROUP = re.compile(r"\b(not?|non|unlikely|poor|weak)[- ]+(an? |the |likely |real )?(buyers?|fits?|customers?|icp)\b|"
                            r"\b(bad|poor|wrong) fits?\b|\birrelevant\b|\bmisfits?\b|\bnon[- ]?buyers?\b", re.I)
ABSTRACT_KEYS = {"other", "unknown", "unclear", "none", "n a", "na", "misc", "miscellaneou", "various", "mixed",
                 "other company", "unknown company", "uncategorized", "unsure"}


MISFIT_POOL_MIN = 60      # with estimated filters, top the pool up to about this many before sampling it
MISFIT_TOPUP_MAX = 300    # most fresh exact-funnel rows that top-up checks


def check_all(specs, row, room=None):
    """Run every spec in order on one row, stopping at the first fail -> {passed, checks} or {error}."""
    out = []
    for sp in specs:
        allow = max(float(sp.get("price_per_row_usd") or 0) * 3, 0.01)
        if room is not None and cost() + allow > room + 1e-9:
            return {"error": "stopped: the run would pass the threshold"}
        try:
            c = run_check(sp, row, allow)
        except DeeplineError as e:
            return {"error": str(e)[:160]}
        out.append(dict(c, check_id=sp["id"]))
        if not c["passed"]:
            break
    return {"passed": all(c["passed"] for c in out), "checks": out}


def misfit_rows(plan, n, seed, spent=0.0, threshold=None, workers=8):
    """(rows, source, note, topup): n companies of the current TAM, rows with or without a website (unbiased).
    With estimated filters the free table can't apply them, so the sample is the latest pool (accounts that passed
    every check, pool_accounts), topped up first with fresh exact-funnel rows that pass every check when it has
    fewer than MISFIT_POOL_MIN (paid, gated; skipped with a note past the threshold). Only when no pool exists is it
    a plain sample of the exact funnel."""
    threshold = THRESHOLD_USD if threshold is None else threshold
    comp = compile_plan(plan)
    ests = estimated_filters(plan)
    labels = " and ".join(str(f.get("label")) for f in ests)
    pool = pool_accounts(plan) if ests else []
    if not ests or not pool:
        got = bucket_sample([("tam", "TRUE")], comp["tam"], n, seed, with_website=False)
        rows = got.get("tam", [])
        if ests:
            return rows, "exact_funnel", ("A plain random sample of the exact filters: no estimated filter has a pool "
                                          "of accounts that passed its check (%s), so shares are of the exact funnel; "
                                          "re-run `estimate`." % labels), None
        return rows, "tam", "A random sample of the current TAM (every applied filter), rows with or without a website.", None
    topup = None
    if len(pool) < MISFIT_POOL_MIN:
        try:
            specs = [spec_for_filter(f) for f in ests]
        except PlanError as e:
            specs, missing_spec = None, str(e)
        share = max(pooled_share(plan), 0.02)
        draw = min(MISFIT_TOPUP_MAX, int(math.ceil((MISFIT_POOL_MIN - len(pool)) / share * 1.25)))
        price = sum(float(sp.get("price_per_row_usd") or 0) for sp in specs or [])
        q = round(draw * price, 4)
        topup = {"target": MISFIT_POOL_MIN, "pool_before": len(pool), "drawn": 0, "passed": 0, "est_usd": q}
        ok, room = gate(q, spent, threshold)
        if specs is None:
            topup["skipped"] = "no top-up: %s" % missing_spec
        elif not ok:
            topup["skipped"] = "a top-up of about $%.2f would pass the threshold" % q
        else:
            before = cost()
            got = bucket_sample([("tam", "TRUE")], comp["tam"], draw + len(pool), "%s-pool" % seed, with_website=False)
            keys = {account_key(a) for a in pool}
            fresh = [r for r in got.get("tam", []) if account_key(to_example(r)) not in keys][:draw]
            from concurrent.futures import ThreadPoolExecutor
            with ThreadPoolExecutor(max_workers=max(1, int(workers))) as ex:
                res = list(ex.map(lambda r: check_all(specs, r, room), fresh))
            add = [to_example(r) for r, c in zip(fresh, res) if c.get("passed")]
            pool = pool + add
            topup.update(drawn=len(fresh), passed=len(add), errors=sum(1 for c in res if "error" in c),
                         cost_usd=round(cost() - before, 4))
    rows = seeded_order(pool, seed)[:n]
    note = ("The final TAM: %d accounts that passed every estimated filter's check (%s)%s." % (
        len(rows), labels, (", %d of them from a top-up of fresh exact-funnel rows" % topup["passed"])
        if topup and topup.get("passed") else ""))
    if topup and topup.get("skipped"):
        note += " The pool has under %d accounts and %s, so shares are of a small sample." % (
            MISFIT_POOL_MIN, topup["skipped"])
    elif len(rows) < MISFIT_POOL_MIN:
        note += " That is under %d accounts, so a group of 1-2 is an anecdote." % MISFIT_POOL_MIN
    return rows, "estimate_pool", note, topup


def misfit_card(i, r):
    """The descriptive columns the free table has (it has no description or keywords). r is a table row, or a
    pool account (to_example shape: already title-cased, size as a label)."""
    if "company_name" not in r and "name" in r:
        return {"i": i, "name": r.get("name"), "domain": r.get("domain"), "industry": r.get("industry"),
                "size": r.get("size"), "founded": r.get("founded"), "location": r.get("location")}
    loc = r.get("location")
    return {"i": i, "name": title(r.get("company_name")), "domain": r.get("domain"),
            "industry": title(r.get("industry")) if r.get("industry") else None,
            "size": size_label(r.get("employee_count")), "founded": r.get("year_founded"),
            "location": ", ".join(title(p.strip()) for p in loc.split(",")) if loc else None}


MISFIT_SYSTEM = (
    "You review a sample of companies from a seller's target market list. For EACH company decide whether it is "
    "plausibly a buyer of what the seller sells. Judge from the name, website, industry, size and location only. "
    "When in doubt, say it is a buyer: only flag companies that clearly are a kind of business that would not buy. "
    "For a company that would not buy, give `group`: a short, plain, plural name for the kind of business it is, "
    "the way a person would say it, 2-5 words, e.g. 'Staffing agencies & recruiters', 'Coworking spaces', "
    "'Freelancer marketplaces', 'Franchise locations', 'Solo consultants', 'Office coffee suppliers'. Use the same "
    "name for companies of the same kind. Never use abstract labels such as 'Not a buyer', 'Non-buyers', 'Bad fit', "
    "'Irrelevant', 'Other' or 'Unknown'. `why`: at most 12 words. For a buyer, group and why are null.")
MISFIT_SCHEMA = {"type": "object", "properties": {"results": {"type": "array", "items": {
    "type": "object", "properties": {"i": {"type": "integer"}, "buyer": {"type": "boolean"},
                                     "group": {"type": ["string", "null"]}, "why": {"type": ["string", "null"]}}}}}}


def market_line(plan):
    """The TAM's filters in plain words, so the judge can spot companies filed under the wrong industry."""
    lines = [l["text"] for l in explain(plan) if not l.get("proposed")]
    return "; ".join(lines) if lines else "no filters"


def misfit_input(seller, cards, market=None):
    return {"model": MISFIT_MODEL, "maxOutputTokens": 3000, "system": MISFIT_SYSTEM, "jsonSchema": MISFIT_SCHEMA,
            "prompt": "Seller: %s\nThe list's filters: %s (industry labels are sometimes wrong).\n\n"
                      "Companies (JSON, one per line):\n%s" % (
                          seller, market or "not given",
                          "\n".join(json.dumps({k: v for k, v in c.items() if v is not None}, ensure_ascii=False)
                                    for c in cards))}


CANON_SCHEMA = {"type": "object", "properties": {"mapping": {"type": "array", "items": {
    "type": "object", "properties": {"label": {"type": "string"}, "canonical": {"type": "string"}}}}}}


def canon_input(seller, labels, market=None):
    return {"model": MISFIT_MODEL, "maxOutputTokens": 2000, "jsonSchema": CANON_SCHEMA,
            "system": "You merge names for kinds of companies found in a seller's target list, so each group is big "
                      "enough to act on. Map every input label to a canonical label. Labels for the same kind of "
                      "business get the same canonical label (the clearest of them). Labels with only 1-2 companies "
                      "that share a broader kind should be merged under one broader plain name that still says what "
                      "the companies are, e.g. 'Shops and local services filed as software' or 'Student clubs and "
                      "associations'. Keep kinds that need a different reason to exclude apart. Canonical labels are "
                      "plain, plural, sentence case, 2-7 words. Never use abstract labels like 'Not a buyer', 'Bad "
                      "fit' or 'Other'.",
            "prompt": "Seller: %s\nThe list's filters: %s\nLabels (with how many companies each):\n%s" % (
                seller, market or "not given", "\n".join("- %s (%d)" % (l, n) for l, n in labels))}


def ai_object(out):
    """The structured result of an ai_inference call: result.object, extracted_json, or the text as JSON."""
    out = out or {}
    obj = (out.get("result") or {}).get("object") or out.get("extracted_json")
    if isinstance(obj, dict):
        return obj
    text = (out.get("result") or {}).get("text") or out.get("output") or ""
    try:
        return json.loads(text) if isinstance(text, str) else (text if isinstance(text, dict) else {})
    except ValueError:
        m = re.search(r"\{.*\}", str(text), re.S)
        try:
            return json.loads(m.group(0)) if m else {}
        except ValueError:
            return {}


def singular_word(w):
    if len(w) > 4 and w.endswith("ies"):
        return w[:-3] + "y"
    if len(w) > 4 and re.search(r"(ss|sh|ch|x)es$", w):
        return w[:-2]
    if len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
        return w[:-1]
    return w


def group_key(label):
    """Case, '&'/'and', punctuation and plurals don't make a different group."""
    t = re.sub(r"&|\+|/", " and ", str(label or "").lower())
    words = [singular_word(w) for w in re.findall(r"[a-z0-9]+", t) if w not in ("and", "or", "the", "a", "an", "of")]
    return " ".join(words)


def clean_group(label):
    """A usable plain group name, or None for an abstract one ('Not a buyer', 'Other')."""
    t = re.sub(r"\s+", " ", str(label or "")).strip(" .-:;\"'")
    if not t or ABSTRACT_GROUP.search(t) or group_key(t) in ABSTRACT_KEYS:
        return None
    words = t.split(" ")
    # Title Case -> sentence case ('Freelancer Marketplaces' -> 'Freelancer marketplaces'); acronyms stay (IT, HR)
    words = [words[0][:1].upper() + words[0][1:]] + [
        w if (len(w) > 1 and w.isupper()) else (w[:1].lower() + w[1:]) for w in words[1:]]
    return " ".join(words)


NAME_STOP = FUNCTION_WORDS | {"llc", "inc", "co", "corp", "ltd", "company", "group", "the", "and", "pllc", "llp", "pc",
                              "usa", "us", "america", "american"}


def suggested_rule(members, icp=None):
    """A starting rule for Claude to refine: the industries most members share (>= half, at least 2, or the one
    member's), never one the plan includes on purpose (that would remove the ICP itself), and the name words that
    recur (>= 2 members and >= 40%), up to 4. Empty when nothing is shared: Claude writes the rule."""
    icp = icp or set()
    n = len(members)
    rule = {}
    inds = {}
    for m in members:
        if m.get("industry"):
            inds[m["industry"].lower()] = inds.get(m["industry"].lower(), 0) + 1
    common = [k for k, v in sorted(inds.items(), key=lambda kv: -kv[1])
              if v >= max(2 if n > 1 else 1, n / 2.0) and k not in icp]
    if common:
        rule["industries"] = common[:3]
    words = {}
    for m in members:
        for w in set(re.findall(r"[a-z][a-z0-9]+", (m.get("name") or "").lower())):
            if w not in NAME_STOP and len(w) > 2:
                words[w] = words.get(w, 0) + 1
    kws = [w for w, v in sorted(words.items(), key=lambda kv: (-kv[1], kv[0])) if v >= 2 and v >= 0.4 * n]
    if kws:
        rule["name_keywords"] = kws[:4]
    return rule


def group_misfits(cards, verdicts, mapping=None, icp=None):
    """[{label, n_in_sample, share, examples, suggested_rule}] from per-company verdicts {i: {buyer, group, why}}.
    Groups whose names normalise the same (case, plurals, '&') merge; `mapping` {label: canonical} merges more.
    The most common spelling in a group is its label (ties: plural, then sentence case)."""
    mapping = mapping or {}
    groups = {}
    for c in cards:
        v = verdicts.get(c["i"])
        if not v or v.get("buyer") is not False:
            continue
        label = clean_group(mapping.get(v.get("group"), v.get("group")))
        if not label:
            continue
        g = groups.setdefault(group_key(label), {"labels": {}, "members": []})
        g["labels"][label] = g["labels"].get(label, 0) + 1
        g["members"].append(dict(c, why=v.get("why")))
    n = len(cards) or 1
    out = []
    for g in groups.values():
        # most common spelling; on a tie a plural one, then sentence case ('Coworking spaces' over 'Coworking Space')
        label = sorted(g["labels"].items(), key=lambda kv: (
            -kv[1], not kv[0].lower().endswith("s"), sum(1 for w in kv[0].split()[1:] if w[:1].isupper()), kv[0]))[0][0]
        ms = g["members"]
        out.append({"label": label, "n_in_sample": len(ms), "share": round_to(len(ms) / float(n), 4),
                    "examples": [{"name": m["name"], "domain": m.get("domain"), "industry": m.get("industry")}
                                 for m in ms[:MISFIT_EXAMPLES]],
                    "why": [m["why"] for m in ms[:3] if m.get("why")],
                    "suggested_rule": suggested_rule(ms, icp)})
    out.sort(key=lambda g: (-g["n_in_sample"], g["label"]))
    return out


def misfit_scan(plan, seller, n=200, seed=None, judge="llm", spent=0.0, threshold=None, workers=4):
    """Sample the current TAM and group the companies that plausibly wouldn't buy (see the section comment)."""
    threshold = THRESHOLD_USD if threshold is None else threshold
    from concurrent.futures import ThreadPoolExecutor
    if not seller or not str(seller).strip():
        raise PlanError('misfit-scan needs --seller "<one line on what the seller sells and to whom>"')
    n = max(1, min(int(n), 1000))
    rows, source, note, topup = misfit_rows(plan, n, seed or "misfit", spent, threshold)
    cards = [misfit_card(i + 1, r) for i, r in enumerate(rows)]
    base = {"seller": seller, "sample_n": len(cards), "sample_source": source, "sample_note": note, "seed": seed}
    topup_usd = float((topup or {}).get("cost_usd") or 0)
    if topup is not None:
        base["pool_topup"] = topup
    if judge == "none":
        return dict(base, rows=cards, groups=None,
                    note="--judge none: Claude groups these itself. For each company that plausibly wouldn't buy, "
                         "name the kind of business in plain words ('Staffing agencies & recruiters'), never 'Not a "
                         "buyer'; then turn the groups into categories and run `preview-category --save`.",
                    cost={"usd": cost(), "calls": 0}, cost_usd=cost())
    batches = [cards[i:i + MISFIT_BATCH] for i in range(0, len(cards), MISFIT_BATCH)]
    calls = len(batches) + 1
    quote = {"tool": MISFIT_TOOL, "model": MISFIT_MODEL, "calls": calls, "unit_price_usd": MISFIT_UNIT,
             "est_usd": round(calls * MISFIT_UNIT, 4), "price": MISFIT_PRICE,
             "what": "%d companies judged in %d calls of up to %d, plus one call to merge group names."
                     % (len(cards), len(batches), MISFIT_BATCH)}
    ok, room = gate(quote["est_usd"] + topup_usd, spent, threshold)
    if not ok:
        return over_threshold(quote, spent, threshold)
    import threading
    lock = threading.Lock()
    errors = []
    market = market_line(plan)

    def one(batch):
        with lock:
            if cost() + MISFIT_UNIT_MAX > room + 1e-9:
                errors.append("stopped: the run would pass the threshold")
                return {}
        try:
            obj = ai_object(run_tool(MISFIT_TOOL, misfit_input(seller, batch, market), allow_usd=MISFIT_UNIT_MAX))
        except DeeplineError as e:
            errors.append(str(e)[:200])
            return {}
        ids = {c["i"] for c in batch}
        return {int(r["i"]): r for r in obj.get("results") or [] if isinstance(r, dict) and r.get("i") in ids}

    verdicts = {}
    with ThreadPoolExecutor(max_workers=max(1, int(workers))) as ex:
        for got in ex.map(one, batches):
            verdicts.update(got)
    labels = {}
    for v in verdicts.values():
        lab = clean_group(v.get("group")) if v.get("buyer") is False else None
        if lab:
            labels[lab] = labels.get(lab, 0) + 1
    mapping, merged = {}, False
    if len({group_key(l) for l in labels}) >= 2 and cost() + MISFIT_UNIT_MAX <= room + 1e-9:
        try:
            obj = ai_object(run_tool(MISFIT_TOOL, canon_input(seller, sorted(labels.items(), key=lambda kv: -kv[1]),
                                                              market), allow_usd=MISFIT_UNIT_MAX))
            mapping = {m["label"]: m["canonical"] for m in obj.get("mapping") or []
                       if isinstance(m, dict) and m.get("label") and clean_group(m.get("canonical"))}
            merged = True
        except DeeplineError as e:
            errors.append("merge: " + str(e)[:200])
    raw_map = {}
    for v in verdicts.values():  # map each raw group (as the judge wrote it) through its cleaned label
        g = v.get("group")
        if g and clean_group(g) in mapping:
            raw_map[g] = mapping[clean_group(g)]
    groups = group_misfits(cards, verdicts, raw_map, icp_industries(plan))
    judged = len(verdicts)
    flagged = sum(1 for v in verdicts.values() if v.get("buyer") is False)
    return dict(base, groups=groups, judged=judged, buyers_in_sample=judged - flagged,
                flagged_in_sample=flagged, unlabelled=flagged - sum(g["n_in_sample"] for g in groups),
                names_merged=merged, errors=errors, quote=quote,
                note=("Groups found inside the current TAM. To suggest one: make it a category with a plain label "
                      "(the group's label), refine suggested_rule, run `preview-category PLAN ID --save` and show "
                      "its one number, `removes`. Drop groups `page` marks too_small. A group seen once in the sample "
                      "is an anecdote: check its rule finds more before suggesting it. Shares are of this sample "
                      "only; never show them as a count."),
                cost={"usd": cost(), "calls": len(batches) + (1 if merged else 0), "model": MISFIT_MODEL},
                cost_usd=cost())


# ---------------------------------------------------------------- starter

STARTER_COLUMNS = ["company_name", "domain", "linkedin_url", "industry", "location", "size_band", "year_founded",
                   "segment"]


def csv_safe(v):
    """A cell that a spreadsheet would run as a formula gets a leading apostrophe, so it stays text."""
    return "'" + v if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r") else v


def starter_row(r):
    loc = r.get("location")
    return [title(r.get("company_name")), r.get("domain"), r.get("linkedin_url"),
            title(r.get("industry")) if r.get("industry") else "",
            ", ".join(title(p.strip()) for p in loc.split(",")) if loc else "",
            (BAND_BY_EC.get(int(r["employee_count"]), (None,) * 5)[4] if r.get("employee_count") is not None else ""),
            r.get("year_founded") or "", r.get("segment")]


def starter_draw(plan, rows):
    """Candidates to draw for `rows` starter rows: with an estimated filter, enough that about `rows` pass."""
    if not estimated_filters(plan):
        return rows
    return min(rows * 10, int(math.ceil(rows / max(pooled_share(plan), 0.1) * 1.3)) + 5)


RULE_CHECK_USD = 0.0009     # standing rules on a survivor: one homepage read (~$0.0007) + one judge call (~$0.0002)
STARTER_SIZES = (100, 250, 500)


def check_order(plan, prices):
    """The check filters' ids, cheapest first (plan order breaks ties); the spot-check rules aren't a check."""
    ids = [f.get("check_id") for f in check_filters(plan)]
    return [c for _, _, c in sorted((float(prices.get(c) or 0), i, c) for i, c in enumerate(ids))]


def prefix_reach(plan, before):
    """Share of rows that pass every check in `before`: from the shared sample when the plan stores one, else the
    product of the filters' pooled shares (exact when `before` is a plan-order prefix). Pure."""
    if not before:
        return 1.0
    ests = check_filters(plan)
    rows = (ests[-1].get("sample_rows") if ests else None) or []
    if rows:
        st = [seq_state(r.get("checks") or {}, before) for r in rows if usable_joint(r, before)]
        st = [x for x in st if x is not None]
        if st:
            return sum(st) / float(len(st))
    share = 1.0
    for f in ests:
        if f.get("check_id") in before:
            share *= filter_share(f)
    return share


def rules_keep_rate(plan):
    """Share of check survivors the standing rules keep: the spot-check rules filter's kept share when the plan
    has one, else plan.standing_rules.keep_rate, else the product of the confirmed rule categories' keep_rate;
    1 when unknown."""
    rf = rules_filter(plan)
    if rf is not None:
        return filter_share(rf)
    sr = plan.get("standing_rules")
    if isinstance(sr, dict) and sr.get("keep_rate") is not None:
        return float(sr["keep_rate"])
    k = 1.0
    for c in standing_categories(plan):
        if c.get("keep_rate") is not None:
            k *= float(c["keep_rate"])
    return k


def already_found(plan, confirmed=None):
    """Accounts a starter list gets for free: fits confirmed in step 2 (plan.confirmed_fits, or `confirmed`) and
    accounts that passed every check while estimating (pool_accounts, minus any the spot-check rules left out).
    -> sorted domains. Pure (tam-core.ts alreadyFound)."""
    conf = confirmed if confirmed is not None else plan.get("confirmed_fits") or []
    doms = {normalize_or_none(d) or str(d).lower() for d in conf}
    doms |= {normalize_or_none(a.get("domain")) for a in pool_accounts(plan) if normalize_or_none(a.get("domain"))}
    return sorted(d for d in doms if d)


def starter_quote_core(plan, prices, confirmed=None, searches=None):
    """What a starter list of 100 / 250 / 500 accounts costs with estimated filters in the plan (None without: the
    pull is free). Two routes, the cheaper one is quoted:
    - check: draw rows of the exact funnel and run the checks cheapest first, each only on rows that passed the
      cheaper ones. Rows checked per passing account = 1 / (the product of the joint conditional shares x the
      rules' keep rate); each check costs its price x the share of rows reaching it.
    - search (when a check has `searches[id]` {price_per_result_usd, match_rate, join_rate, coverage?}: a provider
      search on the check's own field, e.g. AI Ark's funding filter for venture-backed): search results that pass
      the check (match_rate) and land in the exact funnel (join_rate) replace the random rows, then the other
      checks run cheapest first. A starter list stops there (it comes from the `coverage` share of the TAM the
      search finds); a full extraction checks the rest row by row (pass 2).
    Each filter's `cost_per_account_usd` = rows per passing account x share reaching it x its price; the rules
    (the spot-check rules filter, or standing rules) add `rules_cost_per_account_usd` (check_usd per survivor:
    plan.standing_rules.check_usd, default RULE_CHECK_USD). `already_found` accounts (step 2 fits and accounts
    that passed every check while estimating) count first, at $0. Pure (tam-core.ts starterQuoteCore)."""
    ests = check_filters(plan)
    if not ests:
        return None
    searches = searches or {}
    order = check_order(plan, prices)
    rate = 1.0
    for f in ests:
        rate *= filter_share(f)
    keep = rules_keep_rate(plan)
    rf = rules_filter(plan)
    rules = standing_categories(plan)
    sr = plan.get("standing_rules") if isinstance(plan.get("standing_rules"), dict) else {}
    has_rules = bool(rules) or rf is not None or sr.get("check_usd") is not None
    rule_usd = float(sr["check_usd"]) if sr.get("check_usd") is not None else (RULE_CHECK_USD if has_rules else 0.0)
    n_rules = len(rules) or int(sr.get("count", 0) or 0)
    label = {f.get("check_id"): plain_label(f) for f in ests}
    pass_rate = rate * keep
    found = already_found(plan, confirmed)
    n_conf = len({normalize_or_none(d) or str(d).lower() for d in
                  (confirmed if confirmed is not None else plan.get("confirmed_fits") or [])})

    def route(kind, sid=None):
        if kind == "check":
            if pass_rate <= 0:
                return None
            rows_per = 1.0 / pass_rate
            filt = [{"check_id": c, "label": label.get(c), "price_per_row_usd": float(prices.get(c) or 0),
                     "reach": prefix_reach(plan, order[:i])} for i, c in enumerate(order)]
            for x in filt:
                x["cost_per_account_usd"] = rows_per * x["reach"] * x["price_per_row_usd"]
            survivors = rows_per * rate
        else:
            sq = searches[sid]
            p_s = filter_share(ests[0]) if ests[0].get("check_id") == sid else prefix_reach(plan, [sid])
            rest_rate = (rate / p_s) if p_s else 0.0
            if rest_rate * keep <= 0:
                return None
            rows_per = 1.0 / (rest_rate * keep)          # search-found rows (passing sid) per final account
            got = float(sq.get("match_rate") or 1.0) * float(sq.get("join_rate") or 1.0)
            others = [c for c in order if c != sid]
            filt = [{"check_id": sid, "label": label.get(sid), "price_per_row_usd": float(sq["price_per_result_usd"]),
                     "reach": 1.0, "via": "search", "results_per_row": round_to(1.0 / got, 4) if got else None,
                     "cost_per_account_usd": rows_per * float(sq["price_per_result_usd"]) / got if got else 0.0}]
            for i, c in enumerate(others):
                r = prefix_reach(plan, [sid] + others[:i]) / p_s if p_s else 0.0
                filt.append({"check_id": c, "label": label.get(c), "price_per_row_usd": float(prices.get(c) or 0),
                             "reach": r, "cost_per_account_usd": rows_per * r * float(prices.get(c) or 0)})
            survivors = rows_per * rest_rate
        rules_cost = survivors * rule_usd if rule_usd else 0.0
        if rf is not None:
            filt.append({"check_id": rf.get("check_id"), "label": plain_label(rf), "price_per_row_usd": rule_usd,
                         "reach": survivors / rows_per, "via": "rules", "cost_per_account_usd": rules_cost})
        per_acct = sum(x["cost_per_account_usd"] for x in filt if x.get("via") != "rules") + rules_cost
        for x in filt:
            x["reach"] = round_to(x["reach"], 4)
            x["cost_per_account_usd"] = round_to(x["cost_per_account_usd"], 4)
        sizes = []
        for n in STARTER_SIZES:
            paid = max(0, n - len(found))
            sizes.append({"rows": n, "already_found": min(n, len(found)),
                          "checked": int(math.ceil(paid * rows_per - 1e-9)),
                          "est_usd": round_to(paid * per_acct, 2)})
        out = {"route": kind, "per_account_usd": round_to(per_acct, 4), "rows_per_account": round_to(rows_per, 2),
               "filters": filt, "rules_cost_per_account_usd": round_to(rules_cost, 4), "rules_count": n_rules,
               "sizes": sizes}
        if kind == "search":
            out["search"] = {"check_id": sid, "tool": searches[sid].get("tool"),
                             "match_rate": float(searches[sid].get("match_rate") or 1.0),
                             "join_rate": float(searches[sid].get("join_rate") or 1.0),
                             "coverage": searches[sid].get("coverage"), "known": searches[sid].get("known")}
        return out

    af = {"n": len(found), "confirmed": n_conf, "from_estimates": max(0, len(found) - n_conf)}
    routes = [r for r in [route("check")] + [route("search", sid) for sid in order if sid in searches] if r]
    if not routes:
        return {"per_account_usd": None, "already_found": af,
                "sizes": [{"rows": n, "already_found": min(n, len(found)), "checked": None, "est_usd": None}
                          for n in STARTER_SIZES],
                "note": "No sampled company passed every check, so the cost can't be estimated; re-run the estimates.",
                "basis": {"order": order, "pooled_share": round_to(rate, 4)}}
    best = min(routes, key=lambda r: (r["per_account_usd"], r["route"] != "check"))
    per_acct = best["per_account_usd"]
    if best["route"] == "search":
        how = "found with a %s search%s, then checked for the rest" % (
            plain_label(next(f for f in ests if f.get("check_id") == best["search"]["check_id"]), lower=True),
            coverage_words(best["search"]))
    else:
        how = "checking random companies of your TAM, cheapest check first"
    return dict(best, routes=[{"route": r["route"], "per_account_usd": r["per_account_usd"]} for r in routes],
                already_found=af,
                per_checked_row_usd=round_to(per_acct / best["rows_per_account"], 5) if best["rows_per_account"] else None,
                pass_rate=round_to(pass_rate, 4),
                note="About $%.2f an account, %s%s." % (per_acct, how, (", and %d already found %s free" % (
                    len(found), "is" if len(found) == 1 else "are")) if found else ""),
                basis={"order": order, "prices": {c: float(prices.get(c) or 0) for c in order},
                       "pooled_share": round_to(rate, 4), "rules_keep_rate": round_to(keep, 4),
                       "rule_check_usd": rule_usd, "confirmed_fits": n_conf})


COVERAGE_MIN_KNOWN = 10


def coverage_words(sq):
    """' (it covers about 85% of your TAM)' for the quote note; with fewer than COVERAGE_MIN_KNOWN known passing
    accounts measured, how many it found instead (too few to call it a share). Pure (tam-core.ts coverageWords)."""
    cov, known = sq.get("coverage"), sq.get("known")
    if cov is None:
        return ""
    if known is not None and int(known) < COVERAGE_MIN_KNOWN:
        return " (it found %d of the %d known fits it was tried on, too few to say how much of your TAM it covers)" % (
            half_up(float(cov) * int(known)), int(known))
    return " (it covers about %d%% of your TAM)" % half_up(float(cov) * 100)


def search_stats(f, spec):
    """The search block a quote uses for a check: the spec's `search` with the plan's measured numbers
    (filter.search_stats: match_rate, join_rate, coverage) taking precedence."""
    out = dict(spec["search"])
    for k, v in (f.get("search_stats") or {}).items():
        if k in ("match_rate", "join_rate", "coverage", "known") and v is not None:
            out[k] = v
    return out


def starter_quote(plan, confirmed=None):
    """starter-quote PLAN: starter_quote_core with each check's price from its spec (an imported check: $0, and it
    can't run, so the note says so)."""
    prices, missing, searches = {}, [], {}
    for f in check_filters(plan):
        try:
            sp = spec_for_filter(f)
        except PlanError:
            prices[f["check_id"]] = 0.0
            missing.append(f.get("label") or f["check_id"])
            continue
        prices[f["check_id"]] = float(sp.get("price_per_row_usd") or 0)
        if sp.get("search"):
            searches[f["check_id"]] = search_stats(f, sp)
    q = starter_quote_core(plan, prices, confirmed, searches)
    if q is not None and missing:
        q["missing_specs"] = missing
        q["note"] += " %s has no check spec, so a starter pull can't check it yet." % ", ".join(missing)
    return q


# Broad SMART industry groups for a provider search (LinkedIn's current industry names). A search gets the loosest
# firmographics, so a free-table industry maps to its whole group; the free table applies the exact filters after
# the join. Free-table names (LinkedIn's older list) not listed fall back to their own title-cased name.
BROAD_INDUSTRY_GROUPS = [
    ["Software Development", "Technology, Information and Internet", "IT Services and IT Consulting",
     "Computer and Network Security", "Data Infrastructure and Analytics", "Internet Marketplace Platforms",
     "Information Technology & Services", "Computer Software", "Internet"],
    ["Financial Services", "Banking", "Insurance", "Investment Management", "Capital Markets", "Accounting"],
    ["Hospitals and Health Care", "Medical Practices", "Mental Health Care", "Wellness and Fitness Services",
     "Medical Equipment Manufacturing", "Pharmaceutical Manufacturing", "Biotechnology Research"],
    ["Legal Services", "Law Practice", "Business Consulting and Services", "Management Consulting", "Accounting"],
    ["Construction", "Civil Engineering", "Architecture and Planning", "Building Construction",
     "Real Estate"],
    ["Advertising Services", "Marketing Services", "Public Relations and Communications Services"],
]
FREE_TO_BROAD = {
    "computer software": 0, "internet": 0, "information technology and services": 0, "computer & network security": 0,
    "computer and network security": 0, "information technology & services": 0,
    "financial services": 1, "banking": 1, "insurance": 1, "investment management": 1, "accounting": 1,
    "hospital & health care": 2, "medical practice": 2, "mental health care": 2, "health, wellness & fitness": 2,
    "medical devices": 2, "pharmaceuticals": 2, "biotechnology": 2,
    "law practice": 3, "legal services": 3, "management consulting": 3,
    "construction": 4, "civil engineering": 4, "architecture & planning": 4, "real estate": 4,
    "marketing & advertising": 5, "marketing and advertising": 5, "public relations & communications": 5,
}


def broad_industries(plan, spec=None):
    """The search's SMART industry list: the plan's included industries widened to their broad groups (the spec's
    `search.industries` wins). Empty when the plan has no industry filter. Pure (tam-core.ts broadIndustries)."""
    if spec and (spec.get("search") or {}).get("industries"):
        return list(spec["search"]["industries"])
    out = []
    for f in active_filters(plan):
        if f["field"] != "industry" or f["mode"] != "include":
            continue
        for v in f.get("values") or []:
            g = FREE_TO_BROAD.get(str(v).lower())
            for x in (BROAD_INDUSTRY_GROUPS[g] if g is not None else [title(str(v))]):
                if x not in out:
                    out.append(x)
    return out


def search_input(spec, plan, page, size=None, domains=None):
    """The provider search input of a spec's `search` block for this plan. Only the check's own filter
    ({funding_types} = the spec's match values) plus the loosest firmographics: {countries} (the plan's included
    countries) and {industries} (broad_industries). Never size or founded: the provider's firmographics disagree
    with the free table and drop real matches; the join to the free table applies the exact filters. `domains`
    (coverage): only these. Empty filters are dropped. Pure (tam-core.ts searchInput)."""
    sr = spec["search"]
    countries = []
    for f in active_filters(plan):
        if f["mode"] == "include" and f["field"] == "location":
            countries += [title(str(v).split(",")[-1].strip()) for v in f.get("values") or []]
    vals = {"funding_types": list((spec.get("match") or {}).get("value") or []), "countries": sorted(set(countries)),
            "industries": broad_industries(plan, spec), "size": int(size or sr.get("page_size", 100)),
            "page": int(page)}

    def fill(x):
        if isinstance(x, str):
            m = re.match(r"^\{(\w+)\}$", x)
            return vals.get(m.group(1)) if m else x
        if isinstance(x, dict):
            out = {k: fill(v) for k, v in x.items()}
            return {k: v for k, v in out.items() if v not in ([], {}, None)}
        if isinstance(x, list):
            return [fill(v) for v in x]
        return x
    inp = fill(sr["input"])
    if domains:
        inp.setdefault("account", {})["domain"] = {"any": {"include": sorted(domains)}}
    return inp


SEARCH_MAX_RESULTS = 10000   # a provider search serves no results past this one (a spec's search.max_results wins)


def search_pages(spec, total):
    """How many pages of a check's search can be read: all of them, or up to the provider's last result."""
    sr = spec["search"]
    psize = int(sr.get("page_size", 100))
    return min(int(math.ceil(total / float(psize))), int(sr.get("max_results", SEARCH_MAX_RESULTS)) // psize)


def spread_pages(total_pages, seed, cap=None):
    """Page numbers in a seeded order spread across all pages: results come sorted by headcount, so reading pages
    0, 1, 2… would skew toward big, well-known companies. `cap`: the provider's deepest page. Pure (tam-core.ts
    spreadPages)."""
    n = max(0, int(total_pages if cap is None else min(total_pages, cap)))
    return sorted(range(n), key=lambda p: (fnv1a("%s|page|%d" % (seed, p)), p))


def search_pass(spec, item):
    """A search result passes the check on its own data (the same match the per-row check uses)."""
    d = normalize_or_none(get_path(item, spec["search"].get("domain", "link.domain")))
    return d, bool(d) and bool(check_result(dict(spec, result=""), {"domain": d}, item).get("passed"))


def search_route_rows(plan, spec, sql_base, page, allow, size=None):
    """One page of the search route: provider results that pass the spec's check (its match on the result itself),
    joined to the free table (the exact funnel `sql_base`) for the other fields.
    -> {rows, raw, matched, domains (every result's domain), total (totalElements)}."""
    out = run_tool(spec["search"]["tool"], search_input(spec, plan, page, size), allow_usd=allow)
    items = get_path(out, spec["search"].get("list", "content")) or []
    doms, seen = [], []
    for it in items:
        d, ok = search_pass(spec, it)
        if d:
            seen.append(d)
        if ok:
            doms.append(d)
    rows = run_sql("%s AND normalized_domain IN (%s)" % (sql_base, ", ".join(lit(d) for d in sorted(set(doms))))) \
        if doms else []
    return {"rows": rows, "raw": len(items), "matched": len(doms), "domains": seen,
            "total": int(get_path(out, spec["search"].get("total", "totalElements")) or 0)}


def search_coverage(plan, spec, domains, allow):
    """Share of known passing accounts (sample rows that passed the check) the search finds with its own filters:
    one search restricted to their domains. -> {n, found, share, missed}. Paid: price per result found."""
    doms = sorted({d for d in (normalize_or_none(x) for x in domains) if d})
    if not doms:
        return {"n": 0, "found": 0, "share": None, "missed": []}
    out = run_tool(spec["search"]["tool"], search_input(spec, plan, 0, size=min(100, len(doms)), domains=doms),
                   allow_usd=allow)
    items = get_path(out, spec["search"].get("list", "content")) or []
    found = {d for d, _ in (search_pass(spec, it) for it in items)} & set(doms)
    return {"n": len(doms), "found": len(found), "share": round_to(len(found) / float(len(doms)), 4),
            "missed": sorted(set(doms) - found)}


def search_coverage_cmd(plan, check_id, max_n=40, spent=0.0, threshold=None, probe_pages=1, seed="probe"):
    """search-coverage PLAN --check-id ID: how well the check's search stands in for random rows.
    - coverage: share of known passing accounts (the stored sample's rows that passed the check, first `max_n` by
      domain) the search finds with its own filters (one search restricted to their domains);
    - match_rate / join_rate: on `probe_pages` pages spread across the results, the share that passes the check
      on its own data, and of those the share in the exact funnel (joined to the free table).
    With --apply they go on the filter as `search_stats`, which the quote uses."""
    threshold = THRESHOLD_USD if threshold is None else threshold
    f = next((x for x in check_filters(plan) if x.get("check_id") == check_id), None)
    if f is None:
        raise PlanError("no estimated filter with check %s in the plan" % check_id)
    spec = spec_for_filter(f)
    if not spec.get("search"):
        raise PlanError("check %s has no search block" % check_id)
    _, rows = stored_sample(plan)
    doms = sorted({r.get("domain") for r in rows or [] if (r.get("checks") or {}).get(check_id) is True
                   and r.get("domain") and not r.get("selected_on")})[:max_n]
    if not doms:
        doms = sorted({a.get("domain") for a in pool_accounts(plan) if a.get("domain")})[:max_n]
    q = round(len(doms) * spec["search"]["price_per_result_usd"], 4)
    ok, room = gate(q, spent, threshold)
    if not ok:
        return over_threshold({"tools": [spec["search"]["tool"]], "rows": len(doms), "est_usd": q,
                               "what": "One search restricted to %d known passing domains." % len(doms)},
                              spent, threshold)
    cov = search_coverage(plan, spec, doms, max(q * 1.5, 0.01))
    stats = {}
    if probe_pages:
        psize = int(spec["search"].get("page_size", 100))
        q2 = round(probe_pages * psize * spec["search"]["price_per_result_usd"] + 0.0014, 4)
        if not gate(q2, spent + cost(), threshold)[0]:
            stats["skipped"] = "the probe (about $%.2f) would pass the threshold" % q2
        else:
            head = run_tool(spec["search"]["tool"], search_input(spec, plan, 0, size=1), allow_usd=0.01)
            total = int(get_path(head, spec["search"].get("total", "totalElements")) or 0)
            comp = compile_plan(dict(plan, filters=[f for f in plan["filters"] if f.get("field") != "estimated"]))
            base = "SELECT %s, '' AS segment FROM companies WHERE %s AND domain IS NOT NULL" % (COLS, comp["tam"])
            raw = matched = joined = 0
            for pg in spread_pages(search_pages(spec, total), seed)[:probe_pages]:
                r = search_route_rows(plan, spec, base, pg, max(psize * spec["search"]["price_per_result_usd"] * 1.5, 0.01))
                raw, matched = raw + r["raw"], matched + r["matched"]
                joined += len({normalize_or_none(x.get("domain")) for x in r["rows"]})
            stats = {"total": total, "probed": raw, "match_rate": round_to(matched / float(raw), 4) if raw else None,
                     "join_rate": round_to(joined / float(matched), 4) if matched else None}
    cov.update(stats)
    cov.update(check_id=check_id, measured_at=datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), filters="funding type, countries and broad industries")
    return {"coverage": cov, "quote": {"est_usd": q}, "cost_usd": cost()}


def starter(plan, rows, out, spent=0.0, threshold=None, verify_rules=False, reader=None, judge="llm", workers=8,
            extract=False, seed="starter", route=None):
    """Row pull from the free table ($0). With an estimated filter, each drawn account is checked with that filter's
    check (paid, gated) and only passes are written. --verify also reads each homepage and applies the standing
    category rules: matches go to <out>.excluded.csv, 'maybe's stay with a review note."""
    threshold = THRESHOLD_USD if threshold is None else threshold
    reader = reader or DEFAULT_READER
    comp = compile_plan(plan)
    if not out:
        raise PlanError("--out FILE.csv is required")
    if rows < 1 or rows > 100000:
        raise PlanError("--rows must be 1..100000")
    segs = segments_of(plan)
    ests = check_filters(plan)
    specs = [spec_for_filter(f) for f in ests]
    draw = starter_draw(plan, rows)
    case = ("CASE " + " ".join("WHEN %s THEN %s" % (s["cond"], lit(s["name"])) for s in segs) +
            " ELSE %s END" % lit(other_name(plan))) if segs else lit("")
    sql = ("SELECT %s, %s AS segment FROM companies WHERE %s AND domain IS NOT NULL "
           "ORDER BY employee_count DESC, normalized_domain LIMIT %d" % (COLS, case, comp["tam"], draw))
    res = {"rows_requested": rows, "source": TOOL,
           "what": "Companies of the final TAM with a website, largest size band first, then by domain."}
    excluded = []
    cols = STARTER_COLUMNS + (["check"] if specs else []) + (["standing_rule_review"] if verify_rules else [])

    def write(path, items):
        with open(path + ".part", "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(cols + (["excluded_by", "evidence"] if items is excluded else []))
            for it in items:
                r, a = it if items is excluded else (it, None)
                line = starter_row(r)
                if specs:
                    line.append("; ".join("%s: %s" % (c["check_id"], c["reason"]) for c in (r.get("_check") or {}).get("checks", [])))
                if verify_rules:
                    line.append(r.get("_review", ""))
                if a is not None:
                    line += [a["excluded_by"], " | ".join(e["text"] for e in (a.get("flag") or {}).get("evidence", [])[1:3])]
                w.writerow([csv_safe(v) for v in line])
        os.replace(path + ".part", path)

    if not specs:
        data = run_sql(sql)
    else:
        # Reuse before buying: already-found accounts (step 2 fits, accounts that passed every check while
        # estimating) come first at $0. Then candidates in rounds, the checks cheapest first, each only on rows that
        # passed the cheaper ones, until `rows` pass or the threshold stops a round. Search route (cheaper, quoted):
        # pass 1 pages a provider search on one check's own field (pages spread across all of them); pass 2 (a full
        # extraction, or when the search runs dry while short) checks free-table rows the search didn't return.
        from concurrent.futures import ThreadPoolExecutor
        prices = {sp["id"]: float(sp.get("price_per_row_usd") or 0) for sp in specs}
        order = check_order(plan, prices)
        all_specs = [next(sp for sp in specs if sp["id"] == c) for c in order]
        sq = starter_quote(plan)
        base_sql = sql.rsplit(" ORDER BY ", 1)[0]
        rf = rules_filter(plan)
        left = {normalize_or_none(d) for d in (rf or {}).get("left_out") or []} - {None}
        found = [d for d in already_found(plan) if d not in left]
        keep, seen = [], set(left)
        if found:
            for r in run_sql("%s AND normalized_domain IN (%s)" % (base_sql, ", ".join(lit(d) for d in found))):
                d = normalize_or_none(r.get("domain"))
                if d and d not in seen:
                    seen.add(d)
                    keep.append((r, {"passed": True, "already_found": True, "checks": [
                        {"check_id": "already_found", "passed": True,
                         "reason": "already found (a step 2 fit, or passed every check while estimating)"}]}))
        via = None
        if (sq or {}).get("route") == "search" and route != "check" and os.environ.get("TAM_SEARCH_ROUTE") != "0":
            via = next(sp for sp in all_specs if sp["id"] == sq["search"]["check_id"])
        goal = rows
        drawn, checked, log, stopped = [], [], [], None
        allowance = Allowance(round(threshold - spent, 6))
        searched = set()

        def one(r, chain):
            out_r = [{"check_id": r["_via"], "passed": True, "reason": "found by search: %s" % via["search"]["tool"]}] \
                if r.get("_via") else []
            for sp in chain:
                allow = max(prices[sp["id"]] * 3, 0.01)
                if not allowance.hold(allow):
                    return {"error": "stopped: the run would pass the threshold"}
                try:
                    c = run_check(sp, r, allow)
                except DeeplineError as e:
                    return {"error": str(e)[:160]}
                finally:
                    allowance.release(allow)
                out_r.append(dict(c, check_id=sp["id"]))
                if not c["passed"]:
                    break
            return {"passed": all(c["passed"] for c in out_r), "checks": out_r}

        def check_batch(batch, chain, per_row, entry):
            """Run `chain` on the batch (gated); False when the gate stops it."""
            q_round = round(len(batch) * per_row, 4)
            if not gate(q_round, spent + cost(), threshold)[0]:
                entry["skipped"] = "about $%.2f more would pass the threshold" % q_round
                return False
            before = cost()
            with ThreadPoolExecutor(max_workers=max(1, int(workers))) as ex:
                got = list(ex.map(lambda r: one(r, chain), batch))
            drawn.extend(batch)
            checked.extend(got)
            keep.extend((r, c) for r, c in zip(batch, got) if c.get("passed"))
            entry.update(checked=len(batch), passed=sum(1 for c in got if c.get("passed")),
                         cost_usd=round(entry.get("cost_usd", 0) + cost() - before, 4))
            write(out, [dict(r, _check=c) for r, c in keep[:rows]])  # what was paid for is on disk after every round
            return True

        def fresh(rs):
            out_rows = []
            for r in rs:
                d = normalize_or_none(r.get("domain"))
                if d and d not in seen:
                    seen.add(d)
                    out_rows.append(r)
            return out_rows

        quote_first, total, pi, pages = None, 0, 0, []

        def pull():
            """Fill `keep` round by round. Returns the first round's quote when the threshold stops it before it starts."""
            nonlocal total, pi, pages
            quote_first = None
            if via and len(keep) < goal:
                # pass 1: the search, pages in a seeded order spread across all of them
                rest = [sp for sp in all_specs if sp is not via]
                sfilt = sq["filters"]
                per_row = sum(x["price_per_row_usd"] * x["reach"] for x in sfilt[1:] if x.get("via") != "rules")
                got_rate = max(sq["search"]["match_rate"] * sq["search"]["join_rate"], 0.01)
                psize = int(via["search"].get("page_size", 100))
                probe = run_tool(via["search"]["tool"], search_input(via, plan, 0, size=1), allow_usd=0.01)
                total = int(get_path(probe, via["search"].get("total", "totalElements")) or 0)
                pages = spread_pages(search_pages(via, total), seed)
                per_found = 1.0 / max(sq["rows_per_account"], 1.0)    # final passes per search-found row (from the quote)
                for rnd in range(1, (len(pages) if extract else 12) + 1):
                    if len(keep) >= goal or pi >= len(pages):
                        break
                    need = goal - len(keep)
                    n_pages = max(1, min(5, int(math.ceil(need / per_found / got_rate * 1.25 / psize))))
                    q_search = round(n_pages * psize * via["search"]["price_per_result_usd"], 4)
                    entry = {"round": len(log) + 1, "pass": 1}
                    log.append(entry)
                    ok, _ = gate(q_search + n_pages * psize * got_rate * per_row, spent + cost(), threshold)
                    if not ok:
                        entry["skipped"] = "about $%.2f more would pass the threshold" % q_search
                        if quote_first is None and not keep:
                            quote_first = q_search
                        break
                    b0, batch, raw, matched = cost(), [], 0, 0
                    for pg in pages[pi:pi + n_pages]:
                        r = search_route_rows(plan, via, base_sql, pg, max(psize * via["search"]["price_per_result_usd"] * 1.5, 0.01))
                        searched.update(r["domains"])
                        raw, matched = raw + r["raw"], matched + r["matched"]
                        batch += [dict(x, _via=via["id"]) for x in fresh(r["rows"])]
                    pi += n_pages
                    entry.update(pages=pages[pi - n_pages:pi], search_results=raw, search_matched=matched,
                                 in_funnel=len(batch), cost_usd=round(cost() - b0, 4))
                    if batch and not check_batch(batch, rest, per_row, entry):
                        break
                    passes = sum(1 for c in checked if c.get("passed"))
                    if drawn:
                        per_found = max(passes / float(len(drawn)), 0.01)
            if len(keep) < goal and (not via or extract or pi >= len(pages)):
                # the check route, or pass 2: free-table rows (the search didn't return them) through every check
                per_row = (sq or {}).get("per_checked_row_usd") if not via else None
                if not per_row:
                    per_row = sum(prices[c] * prefix_reach(plan, order[:i]) for i, c in enumerate(order))
                not_in = (" AND normalized_domain NOT IN (%s)" % ", ".join(lit(d) for d in sorted(searched))) if searched else ""
                rate = max(pooled_share(plan), 0.005)
                limit = min(max(goal - len(keep), 1) * 50, int(math.ceil((goal - len(keep)) / rate * 1.25)) + 5)
                offset = 0
                for rnd in range(1, (10 ** 6 if extract else 4) + 1):
                    if len(keep) >= goal:
                        break
                    batch_all = run_sql("%s%s ORDER BY employee_count DESC, normalized_domain LIMIT %d OFFSET %d" % (
                        base_sql, not_in, limit, offset))
                    if not batch_all:
                        break
                    offset += len(batch_all)
                    batch = fresh(batch_all)
                    entry = {"round": len(log) + 1, "pass": 2 if via else 1}
                    log.append(entry)
                    if not batch:
                        continue
                    if not check_batch(batch, all_specs, per_row, entry):
                        if quote_first is None and not keep and not drawn:
                            quote_first = round(len(batch) * per_row, 4)
                        break
                    r_now = max(sum(1 for c in checked if c.get("passed")) / float(len(checked)) if checked else 0.0, 0.005)
                    limit = min(max(goal - len(keep), 1) * 50, int(math.ceil((goal - len(keep)) / r_now * 1.25)) + 5)
            return quote_first

        # the whole pull is the next step, so ask before starting one that would pass the threshold part-way
        whole = 0 if extract else round(max(0, goal - len(keep)) * ((sq or {}).get("per_account_usd") or 0), 4)
        if not gate(whole, spent + cost(), threshold)[0]:
            quote_first = whole
        else:
            try:
                quote_first = pull()
            except DeeplineError as e:
                if not keep:
                    raise
                stopped = str(e)[:300]  # keep what was already found and paid for
        if quote_first is not None and not drawn:
            return over_threshold({"tools": [t for sp in all_specs for t in check_tools(sp)], "est_usd": quote_first,
                                   "order": order, "what": "Accounts checked with %s, cheapest first, until %d pass."
                                   % (", ".join(order), rows)}, spent + cost(), threshold)
        keep = keep[:rows]
        cw = coverage_words((sq or {}).get("search") or {}) if via else ""
        res["check"] = {
            "how": ("candidates came from a %s search (pages spread across all %d results), joined to your other "
                    "filters, then checked with %s, cheapest first%s" % (
                        via["id"], total, ", ".join(sp["id"] for sp in all_specs if sp is not via) or "nothing else",
                        cw)
                    if via else "each drawn account was checked with %s, cheapest first, each check only on accounts "
                    "that passed the cheaper ones; only passes are written" % ", ".join(order)),
            "route": "search" if via else "check", "order": order, "drawn": len(drawn),
            "already_found": sum(1 for _, c in keep if c.get("already_found")),
            "passed": sum(1 for c in checked if c.get("passed")),
            "failed": sum(1 for c in checked if c.get("passed") is False),
            "errors": sum(1 for c in checked if "error" in c), "rounds": log,
            "cost_usd": round(sum(x.get("cost_usd", 0) for x in log), 4),
            "short": max(0, rows - len(keep)), "quote": sq}
        if stopped:
            res["check"]["stopped"] = stopped
        if via:
            res["check"]["pass2"] = any(x.get("pass") == 2 for x in log)
        data = [dict(r, _check=c) for r, c in keep]
    if verify_rules:
        accts = []
        for r in data:
            a = to_example(r, r.get("segment"))
            a["_row"] = r
            accts.append(a)
        v = verify(plan, accts, reader, spent + cost(), threshold, None, 6, judge=judge)
        if not v.get("ran"):
            write(out, data)  # the pulled rows stay, without the homepage check
            return dict(v, count=len(data), csv_path=os.path.abspath(out), cost_usd=cost(),
                        note="The rows are saved. Only the homepage check is waiting for approval.")
        kept = []
        for a in v["accounts"]:
            r = a.pop("_row")
            if a.get("excluded_by"):
                excluded.append((r, a))
            else:
                kept.append(dict(r, _review=", ".join(a.get("review") or []),
                                 _verdict=a["verify"]["verdict"]))
        data = kept
        res["verify"] = {k: v[k] for k in ("counts", "standing_rules", "quote", "stopped")}
    write(out, data)
    res.update(count=len(data), csv_path=os.path.abspath(out))
    if verify_rules:
        xp = re.sub(r"(\.csv)?$", ".excluded.csv", out, count=1)
        write(xp, excluded)
        res.update(excluded=len(excluded), excluded_csv_path=os.path.abspath(xp))
    res["cost_usd"] = cost()
    return res


# ---------------------------------------------------------------- crosscheck

def crosscheck_inputs(plan):
    """discolike_count inputs from the plan: countries (ISO-2) and, for state-level location values in a single
    country, its states; plus the size range. Explicit plan.crosscheck.discolike values win."""
    inputs = dict((plan.get("crosscheck") or {}).get("discolike") or {})
    derived = []
    if "country" not in inputs:
        cs, states, whole = [], {}, set()
        for f in active_filters(plan):
            if f["field"] == "location" and f["mode"] == "include":
                for v in f["values"]:
                    parts = [p.strip() for p in str(v).lower().split(",")]
                    if parts[-1] not in COUNTRY_ISO:
                        continue
                    iso = COUNTRY_ISO[parts[-1]]
                    cs.append(iso)
                    if len(parts) == 1:
                        whole.add(iso)
                    else:
                        states.setdefault(iso, []).append(parts[-2])
        if cs:
            inputs["country"] = sorted(set(cs))
            derived.append("country")
            # DiscoLike's state filter needs exactly one country; a whole-country value means no state filter
            if "state" not in inputs and len(inputs["country"]) == 1 and states and not whole:
                inputs["state"] = sorted(set(title(x) for x in states[inputs["country"][0]]))
                derived.append("state")
    if "employee_range" not in inputs:
        bands = []
        for f in active_filters(plan):
            if f["field"] == "size" and f["mode"] == "include":
                bands += size_mapping(f["values"])["bands"]
        if bands:
            bs = sorted((BAND_BY_ID[b] for b in set(bands)), key=lambda b: b[1])
            inputs["employee_range"] = "%d,%d" % (bs[0][1], bs[-1][2] or 1000000)
            derived.append("employee_range")
    return inputs, derived


def crosscheck(plan, total=None):
    exe = deepline_exe()
    d = subprocess.run([exe, "describe", "discolike_count"], capture_output=True, text=True)
    if "Cost: Free" not in d.stdout:
        raise DeeplineError("discolike_count is not listed as free right now; not calling it.")
    inputs, derived = crosscheck_inputs(plan)
    out = run_tool("discolike_count", inputs)
    res = {"source": "discolike_count", "inputs": inputs, "derived_from_plan": derived,
           "count": out.get("count"), "cost_usd": cost(),
           "note": "A second source with its own industry taxonomy. Use it as a sanity check in chat; don't put "
                   "a range on the page. Industry/category filters only match if the plan's crosscheck.discolike "
                   "sets 'category'."}
    if total:
        res["ours"] = total
        if out.get("count"):
            res["ratio"] = round(float(out["count"]) / total, 3)
    return res


# ---------------------------------------------------------------- competitors

COMPETITOR_SOURCES = {
    # name: (tool, price text, est per call, free?)
    "contextdev": ("contextdev_get_web_competitors", "about $0.008 per call (max $0.01), up to 10 competitors "
                   "with a description", 0.01, False),
    "hunter": ("hunter_discover", "free, up to 100 lookalikes, no descriptions", 0.0, True),
    "buyercaddy": ("buyercaddy_get_competitors", "$0.014 per call, up to 20", 0.014, False),
}
DEFAULT_COMPETITOR_SOURCES = ["contextdev", "hunter"]


UNRESOLVABLE = re.compile(r"dns resolution failed|no brand data|branding not present|could not resolve|hostname does not exist|nxdomain|"
                          r"name or service not known|domain (does not|doesn't) (exist|resolve)", re.I)
UNRESOLVABLE_HINT = "pass --domain with a real comparable seller, e.g. from its comparison pages"


def competitors(plan, seed_domain=None, sources=None, spent=0.0, threshold=THRESHOLD_USD):
    """Competitor domains for the seller, merged across sources, for plan.lookalike_domains.

    contextdev gave the most accurate direct competitors
    (B2B coffee suppliers for a B2B coffee seller, with descriptions); hunter is free and wider but mixes in
    consumer brands (Starbucks, Death Wish); buyercaddy was in between at the highest price.
    """
    sources = sources or DEFAULT_COMPETITOR_SOURCES
    for src in sources:
        if src not in COMPETITOR_SOURCES:
            raise PlanError("unknown competitor source %r (use %s)" % (src, ", ".join(COMPETITOR_SOURCES)))
    raw = (seed_domain or (plan.get("company") or {}).get("domain") or "").lower()
    dom = normalize_domain(raw)
    host = next((h for h in SHARED_HOSTS if dom == h or dom.endswith("." + h)), None)
    if host:
        raise PlanError("%s is on a shared host (%s): competitor tools would analyse %s itself (tested: contextdev "
                        "returned Heroku, Netlify, Render…). Pass --domain with the seller's real domain, or a "
                        "well-known company that sells the same thing." % (dom, host, host))
    est = round(sum(COMPETITOR_SOURCES[s][2] for s in sources), 4)
    quote = {"what": "Competitors of %s from %s" % (dom, ", ".join(sources)), "est_usd": est,
             "unit_price": {s: COMPETITOR_SOURCES[s][1] for s in sources}}
    ok, room = gate(est, spent, threshold)
    if not ok:
        return over_threshold(quote, spent, threshold)
    exe = deepline_exe()
    details, errors, unresolvable = {}, {}, []
    countries = [COUNTRY_ISO[v.lower()] for f in active_filters(plan) if f["field"] == "location" and f["mode"] == "include"
                 for v in f["values"] if v.lower() in COUNTRY_ISO]
    for src in sources:
        tool, _, unit, free = COMPETITOR_SOURCES[src]
        if free:
            d = subprocess.run([exe, "describe", tool], capture_output=True, text=True)
            if "Cost: Free" not in d.stdout:
                errors[src] = "not listed as free right now; skipped"
                continue
        if cost() + unit > room + 1e-9:
            errors[src] = "skipped: would pass the $%.2f threshold" % threshold
            continue
        try:
            if src == "hunter":
                payload = {"similar_to": {"domain": dom}}
                if countries:
                    payload["headquarters_location"] = {"include": [{"country": c} for c in sorted(set(countries))]}
                rows = [{"domain": r.get("domain"), "name": r.get("organization")}
                        for r in run_tool(tool, payload).get("data") or []]
            elif src == "contextdev":
                out = run_tool(tool, {"domain": dom, "numCompetitors": 10}, allow_usd=0.02)
                if not out.get("competitors") and UNRESOLVABLE.search(json.dumps(out, default=str)):
                    unresolvable.append(src)
                rows = [{"domain": c.get("domain"), "name": c.get("name"), "description": c.get("description"),
                         "confidence": c.get("confidence")}
                        for c in out.get("competitors") or []]
            else:
                out = run_tool(tool, {"companyDomain": dom, "size": 20}, allow_usd=0.02)
                rows = []
                for x in (out.get("data") or out.get("competitors") or out.get("results") or []):
                    if isinstance(x, dict):
                        rows.append({"domain": x.get("domain") or x.get("companyDomain") or x.get("website"),
                                     "name": x.get("name") or x.get("companyName")})
        except DeeplineError as e:
            errors[src] = str(e)[:200]
            if UNRESOLVABLE.search(str(e)):
                unresolvable.append(src)
            continue
        for r in rows:
            try:
                d = normalize_domain(r.get("domain") or "")
            except PlanError:
                continue
            if d == dom:
                continue
            e = details.setdefault(d, {"name": r.get("name"), "sources": []})
            e["sources"].append(src)
            if r.get("description") and not e.get("description"):
                e["description"] = r["description"]
    order = sorted(details, key=lambda d: (-len(details[d]["sources"]), "contextdev" not in details[d]["sources"], d))
    if unresolvable:
        return {"error": "seller_domain_unresolvable", "hint": UNRESOLVABLE_HINT, "seller": dom,
                "sources": unresolvable, "errors": errors, "partial_domains": order, "ran": True, "cost_usd": cost()}
    return {"lookalike_domains": {"seller": dom, "source": " + ".join(sources), "domains": order,
                                  "details": {d: details[d] for d in order}},
            "errors": errors, "quote": quote, "ran": True,
            "note": "Paste lookalike_domains into the plan. badfits flags any of these found in the market as likely "
                    "competitors; two sources agreeing counts as a second signal. The descriptions also suggest "
                    "competitor keywords for the category.",
            "cost_usd": cost()}


def lookalikes(plan, seed_domain=None):
    """Free-only competitor list (Hunter). Kept for compatibility; prefer `competitors`."""
    res = competitors(plan, seed_domain, ["hunter"])
    return dict(res, domains=res.get("lookalike_domains", {}).get("domains", []))


# ---------------------------------------------------------------- main

def with_proposed_rows(plan):
    """The plan plus one 'proposed' funnel row per proposed category that no filter mentions yet.

    On by default; set plan.show_proposed_in_funnel = false to turn it off. The rows are never applied.
    """
    if plan.get("show_proposed_in_funnel", True) is False:
        return plan
    used = {v for f in plan["filters"] if f["field"] == "category" for v in f.get("values") or []}
    ids = {f["id"] for f in plan["filters"]}
    extra = []
    for c in plan.get("categories", []):
        if category_status(c) != "proposed" or c["id"] in used:
            continue
        fid = "proposed-" + c["id"]
        while fid in ids:
            fid += "-1"
        ids.add(fid)
        row = {"id": fid, "field": "category", "mode": "exclude", "values": [c["id"]], "status": "proposed",
               "inferred": c.get("inferred", True)}
        if c.get("description"):
            row["evidence"] = c["description"]
        extra.append(row)
    return dict(plan, filters=plan["filters"] + extra) if extra else plan


CROSSCHECK_SKIPPED = ("Second opinion skipped: plan.crosscheck.discolike.category isn't set, and without it DiscoLike "
                      "counts every industry (about 4.5x too high in testing). Set it to DiscoLike's own categories "
                      "to get one.")


CROSSCHECK_SKIPPED_ESTIMATE = ("Second opinion skipped: the funnel includes a filter estimated from a sample (a paid "
                               "per-company check), which DiscoLike can't apply, so its count wouldn't be comparable.")


def crosscheck_category(plan):
    return ((plan.get("crosscheck") or {}).get("discolike") or {}).get("category")


def page_crosscheck(cc):
    """crosscheck output -> the page's {source, count, note} shape."""
    cat = cc["inputs"].get("category")
    cat = ", ".join(cat) if isinstance(cat, list) else str(cat)
    bits = ["DiscoLike category %s" % cat]
    if cc["inputs"].get("country"):
        c = cc["inputs"]["country"]
        bits.append("country " + (", ".join(c) if isinstance(c, list) else str(c)))
    if cc["inputs"].get("state"):
        st = cc["inputs"]["state"]
        bits.append(("state " if not isinstance(st, list) or len(st) == 1 else "states ")
                    + (", ".join(st) if isinstance(st, list) else str(st)))
    if cc["inputs"].get("employee_range"):
        bits.append("%s employees" % str(cc["inputs"]["employee_range"]).replace(",", "–"))
    return {"source": "DiscoLike", "count": cc.get("count"),
            "note": "A second source with its own industry taxonomy (%s). Recounted every time this page is built "
                    "with --crosscheck." % "; ".join(bits)}


def budget_doc(src=None, spent=None, threshold=None, default_limit=THRESHOLD_USD):
    """tam/current.budget from a file (a budget object or a whole tam/current) and/or --spent/--threshold.
    `default_limit`: the limit when neither has one (the run folder's saved limit, else $10)."""
    b = {}
    if src:
        if isinstance(src, dict):
            raw = src
        else:
            with open(src, encoding="utf-8") as f:
                raw = json.load(f)
        b = raw.get("budget") if isinstance(raw.get("budget"), dict) else raw
    limit = b.get("threshold_usd")  # only a missing limit means the default: 0 is a real limit
    out = {"threshold_usd": default_limit if limit is None else float(limit), "spent_usd": float(b.get("spent_usd") or 0),
           "log": list(b.get("log") or [])}
    if b.get("ask"):
        out["ask"] = b["ask"]
    if spent is not None:
        out["spent_usd"] = float(spent)
    if threshold is not None:
        out["threshold_usd"] = float(threshold)
    return out


# ---------------------------------------------------------------- page scenarios (preloaded likely clicks)

SCENARIO_CAP = 25


def scenario_plans(plan, cap=SCENARIO_CAP):
    """[(key, plan after that change)], most likely clicks first: exclude each proposed category, then remove each
    applied filter, then flip each applied filter's mode. `plan` is the page's plan (with proposed rows).
    A change that would make the plan invalid is skipped."""
    out = []
    cats = plan.get("categories", [])
    for c in cats:
        if category_status(c) != "proposed":
            continue
        new = json.loads(json.dumps(plan))
        for c2 in new.get("categories", []):
            if c2["id"] == c["id"]:
                c2["status"] = "confirmed"
        rows = [f for f in new["filters"] if is_proposed_filter(f) and (f.get("values") or [None])[0] == c["id"]]
        if rows:
            for f in rows:
                f.pop("status", None)
        else:
            ids = {f["id"] for f in new["filters"]}
            fid = "exclude-" + c["id"]
            while fid in ids:
                fid += "-1"
            new["filters"].append({"id": fid, "field": "category", "mode": "exclude", "values": [c["id"]]})
        out.append(("exclude:" + c["id"], new))
    active = [f for f in plan["filters"] if not is_proposed_filter(f)]
    for f in active:
        new = dict(plan, filters=[x for x in plan["filters"] if x is not f])
        out.append(("remove:" + f["id"], new))
    for f in active:
        if f["field"] in ("size", "estimated"):  # include-only: size on the page, estimates by definition
            continue
        flipped = dict(f, mode="exclude" if f["mode"] == "include" else "include")
        new = dict(plan, filters=[flipped if x is f else x for x in plan["filters"]])
        out.append(("flip:" + f["id"], new))
    good = []
    for key, sp in out:
        try:
            validate(sp)
        except PlanError:
            continue
        good.append((key, sp))
        if len(good) >= cap:
            break
    return good


def scenario_columns(sp):
    """[(alias, [atoms])] for everything a scenario's funnel needs: steps, segments, 'Other', and what each
    still-proposed row would remove. The condition is ' AND '.join(atoms), the same text `counts` builds.
    Broad and category-in-market counts aren't shown per scenario, so they aren't counted."""
    cats = {c["id"]: c for c in sp.get("categories", [])}
    segs = segments_of(sp)
    acc, cols = [], []
    for i, f in enumerate(active_filters(sp)):
        acc.append(step_cond(f, cats))
        cols.append(("step_%d" % i, list(acc)))
    tam = list(acc) or ["TRUE"]
    cols += [("seg_%d" % j, tam + [sg["cond"]]) for j, sg in enumerate(segs)]
    cols.append(("seg_other", tam + [other_cond(segs)]))
    proposed = {(f.get("values") or [None])[0] for f in sp["filters"] if is_proposed_filter(f)}
    for k, c in enumerate(sp.get("categories", [])):
        if c["id"] in proposed:
            cols.append(("cat_left_%d" % k, tam + [category_cond(c)]))
    cols += segment_split_columns(sp, segs)
    return cols, segs


def scenario_batches(scen, width=None):
    """One column per DISTINCT condition across all scenarios (most repeat), grouped and split like a batched
    `counts`. Returns (batches, [(key, plan, segs, {funnel alias: column alias})])."""
    conds, cols, per = {}, [], []
    for key, sp in scen:
        sc_cols, segs = scenario_columns(sp)
        m = {}
        for alias, atoms in sc_cols:
            cond = " AND ".join(atoms)
            if cond not in conds:
                conds[cond] = "c%d" % len(conds)
                cols.append((conds[cond], atoms, "distinct"))
            m[alias] = conds[cond]
        per.append((key, sp, segs, m))
    return group_batches(cols, width or BATCH_COLUMNS), per


def scenario_result(sp, segs, m, vals):
    row = {alias: vals[col] for alias, col in m.items()}
    for k in range(len(sp.get("categories", []))):
        row.setdefault("cat_left_%d" % k, 0)
        row.setdefault("cat_broad_%d" % k, 0)
    row.setdefault("broad", 0)
    c = counts_from_row(sp, row, segs)
    filters = []
    for f in c["filters"]:
        o = {"id": f["id"], "count_after": f["count_after"], "w": f["w"], "status": f["status"]}
        if f["status"] == "proposed":
            o["would_remove"] = f["would_remove"]
        filters.append(o)
    return {"total": c["total"], "total_status": c["total_status"], "filters": filters,
            "segments": [{"name": g["name"], "count": g["count"], "status": g["status"]} for g in c["segments"]]}


def scenarios(plan, cap=SCENARIO_CAP, width=None, workers=3):
    """Preloaded page states for likely clicks: ({key: {total, total_status, filters, segments}}, meta).
    `plan` is the plan as given (proposed rows are added here, as `page` does)."""
    import time
    t0 = time.time()
    plan = with_proposed_rows(plan)
    scen = scenario_plans(plan, cap)
    batches, per = scenario_batches(scen, width)
    vals = run_batches(batches, workers)
    out = {key: scenario_result(sp, segs, m, vals) for key, sp, segs, m in per}
    return out, {"scenarios": len(out), "columns": sum(len(b["cols"]) for b in batches), "queries_planned": len(batches),
                 "seconds": round(time.time() - t0, 1)}


def page(plan, with_catalog=True, with_crosscheck=False, budget=None):
    """The tam/current document, ready to write as-is."""
    plan = with_proposed_rows(plan)
    c = counts(plan)
    comp = plan.get("company") or {}
    doc = {
        "step": plan.get("step", 1),
        "company": {k: comp.get(k) for k in ("name", "domain")} if comp else None,
        "total": c["total"], "total_status": c["total_status"], "total_note": c["total_note"],
        "filters": c["filters"], "segments": c["segments"], "segments_note": c["segments_note"],
        "categories": c["categories"],
        "assumptions": plan.get("assumptions", []),
        "data_note": c["data_note"],
        "notes": [],
        "updated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    if with_catalog:
        doc["fields"] = catalog(plan)["fields"]
    if with_crosscheck:
        if estimated_filters(plan):
            doc["notes"].append(CROSSCHECK_SKIPPED_ESTIMATE)
        elif crosscheck_category(plan):
            doc["crosscheck"] = page_crosscheck(crosscheck(plan, c["total"]))
        else:
            doc["notes"].append(CROSSCHECK_SKIPPED)
    if budget is not None:
        doc["budget"] = budget
    ov = page_overlap(plan, c)
    if ov:
        doc["estimate_overlap"] = ov
    mark_too_small(doc)
    return doc


def page_overlap(plan, c):
    """estimate_overlap for the page from a counts result (exact segment counts and total). Pure."""
    est = c.get("estimate") or {}
    if len(check_filters(plan)) < 2 or not est:
        return None
    raw_total = est.get("unscaled_total") or 0
    seg_raw = [(s["name"], s.get("count_unscaled", s["count"])) for s in c.get("segments") or []] or \
        [(other_name(plan), raw_total)]
    return estimate_overlap(plan, seg_raw, raw_total, c["total"])


TOO_SMALL_MIN, TOO_SMALL_SHARE = 25, 0.005


def too_small_cutoff(total):
    """A proposed exclusion is worth showing only if it removes at least max(25, 0.5% of the total)."""
    return max(TOO_SMALL_MIN, TOO_SMALL_SHARE * float(total or 0))


def mark_too_small(doc):
    """Set too_small: true on each proposed category (and its row) whose would_remove is under the cutoff.
    Returns [{id, label, removes}] for the ones marked, so Claude can drop them before showing the page."""
    cut = too_small_cutoff(doc.get("total"))
    cats = {c["id"]: c for c in doc.get("categories") or []}
    small = []
    for f in doc.get("filters") or []:
        if f.get("status") != "proposed" or f.get("field") != "category":
            continue
        c = cats.get((f.get("values") or [None])[0])
        if c is None:
            continue
        # competitors were asked for by the user, so they always show, whatever their size
        is_small = c.get("kind") != "competitor" and (f.get("would_remove") or 0) < cut
        f["too_small"] = c["too_small"] = is_small
        if is_small:
            small.append({"id": c["id"], "label": c.get("label"), "removes": f.get("would_remove") or 0})
    return small


def too_small_note(small, total):
    if not small:
        return None
    return ("Too small to suggest (removes under %s, i.e. max(%d, %s%% of %s)): %s. Drop them from the plan before "
            "showing the page." % (fmt_n(too_small_cutoff(total)), TOO_SMALL_MIN, ("%g" % (TOO_SMALL_SHARE * 100)),
                                   fmt_n(total or 0), "; ".join("%s (%s, removes %s)" % (
                                       x["label"], x["id"], fmt_n(x["removes"])) for x in small)))


# ---------------------------------------------------------------- apply-update (page payload -> plan)

MODE_WORDS = {"include": "Include only", "exclude": "Exclude"}
MODE_PREFIX = re.compile(r"^(include only|include|only|exclude|excluding|without)\b\s*:?\s*", re.I)


def same_values(a, b):
    norm = lambda vs: [str(v).strip().lower() if isinstance(v, str) else v for v in (vs or [])]
    return norm(a) == norm(b)


def swap_mode_word(label, mode):
    """'Exclude X' -> 'Include only X' when only the mode changed; labels without a mode word stay as they are."""
    m = MODE_PREFIX.match(label or "")
    if not m:
        return label
    word = MODE_WORDS[mode]
    if label[:1].islower():
        word = word.lower()
    return word + " " + label[m.end():]


def sentence_case(label):
    return label[:1].upper() + label[1:] if label else label


def apply_update(raw, payload):
    """Map a tam_update_filters payload (the page's filter list) back onto plan filters.

    - Order and membership follow the payload; plan filters missing from it are removed.
    - Field and values unchanged: the plan's own label is kept (only its mode word swaps if the mode changed).
    - Values changed or a new filter: the page's label, sentence-cased like the plan's labels.
    - proposed:true -> status 'proposed' (not applied); without it a category row is applied.
    - A changed custom filter keeps its sql and gets a warning (the page can't write SQL).
    Returns (new plan, change lines, warnings). The caller validates.
    """
    items = payload.get("filters") if isinstance(payload, dict) else payload
    if not isinstance(items, list):
        raise PlanError("payload needs a 'filters' list (a tam_update_filters request)")
    old = {f["id"]: f for f in raw.get("filters", [])}
    cats = {c.get("id"): c for c in raw.get("categories", [])}
    new, changes, warnings = [], [], []

    def page_label(f, label):
        """The page's label, unless it is just our own auto label in other casing (then auto-label it)."""
        try:
            auto = auto_label(f, cats)
        except (KeyError, TypeError, ValueError, IndexError):
            auto = None
        if not label or (auto and label.lower() == auto.lower()):
            f.pop("label", None)
        else:
            f["label"] = sentence_case(label)

    for p in items:
        fid = p.get("id")
        if not fid:
            raise PlanError("every payload filter needs an id")
        o = old.get(fid)
        label = (p.get("label") or "").strip()
        if o is None:
            f = {"id": fid, "field": p.get("field"), "mode": p.get("mode"), "values": p.get("values") or [],
                 "inferred": False}
            if p.get("note"):
                f["note"] = p["note"]
            if p.get("proposed"):
                f["status"] = "proposed"
                cat = cats.get((f["values"] or [None])[0]) or {}
                f["inferred"] = cat.get("inferred", True)
            page_label(f, label)
            if f["field"] == "custom":
                warnings.append("New custom filter %s needs a 'sql' fragment before it can be counted." % fid)
            new.append(f)
            changes.append("added %s" % fid)
            continue
        f = json.loads(json.dumps(o))
        field_same = p.get("field", o["field"]) == o["field"]
        vals_same = field_same and (o["field"] == "custom" or same_values(p.get("values"), o.get("values")))
        mode = p.get("mode", o["mode"])
        what = []
        if not field_same:
            f["field"] = p["field"]
            f.pop("sql", None)
            what.append("field")
        if not vals_same:
            f["values"] = p.get("values") or []
            what.append("values")
            page_label(f, label)
        elif o.get("label"):
            f["label"] = o["label"] if mode == o["mode"] else swap_mode_word(o["label"], mode)
        if mode != o["mode"]:
            f["mode"] = mode
            what.append("mode")
        if o["field"] == "custom":
            if p.get("note") and p["note"] != o.get("note"):
                f["note"] = p["note"]
                warnings.append("Custom filter %s changed on the page; rewrite its 'sql' to match: %s" % (fid, p["note"]))
                what.append("note")
        if p.get("proposed"):
            if not is_proposed_filter(o):
                what.append("now proposed")
            f["status"] = "proposed"
        elif is_proposed_filter(o):
            f.pop("status", None)
            what.append("now applied")
        if what and any(w in what for w in ("field", "values", "mode")):
            f["inferred"] = False
        new.append(f)
        if what:
            changes.append("%s: %s" % (fid, ", ".join(what)))
    for fid in old:
        if fid not in {p.get("id") for p in items}:
            changes.append("removed %s" % fid)
    out = dict(raw)
    out["filters"] = new
    return out, changes, warnings


# ---------------------------------------------------------------- anchors (ICP from showcased companies)
#
# A seller's site shows the companies it wants to be seen with (logo strips, case studies). `anchors` looks those
# companies up and turns what they share into suggested filters, instead of guessing generic industries.
# Nothing here is specific to one seller: every name comes from the run's own input.

LIMADATA_USD = 0.028          # limadata_enrich_company, `deepline describe`: "$0.028 per call"
CRUST_FUNDING_USD = 0.08      # crustdata_v3_company_enrich fields=["funding"]: billed $0.08 per matched company (measured)
ANCHOR_COUNTRY_SHARE = 0.8    # suggest the countries that together cover this share of anchors
NEIGHBOUR_MIN = 1000          # a neighbour industry needs at least this many companies in the suggested market...
NEIGHBOUR_SHARE = 0.10        # ...and at least this share of the anchors' own labels' count there
FOUNDED_MIN_KNOWN = 2 / 3.0   # suggest a founded floor only when this share of anchors has a year
VC_ROUNDS = {"angel", "pre_seed", "seed", "series_a", "series_b", "series_c", "series_d", "series_e", "series_f",
             "series_g", "series_h", "series_i", "series_j", "series_unknown", "venture", "convertible_note",
             "corporate_round", "private_equity", "growth", "late_stage_venture", "early_stage_venture"}

# Close neighbours in the free table's (old LinkedIn) industry labels. Only offered when the label exists in the
# table with a meaningful count inside the suggested market, and always marked inferred / low confidence.
INDUSTRY_NEIGHBOURS = {
    "computer software": ["internet", "information technology and services"],
    "internet": ["computer software", "information technology and services"],
    "information technology and services": ["computer software", "internet", "computer & network security"],
    "computer & network security": ["computer software", "information technology and services"],
    "financial services": ["banking", "investment management"],
    "banking": ["financial services"],
    "insurance": ["financial services"],
    "marketing and advertising": ["design", "public relations and communications", "online media"],
    "accounting": ["financial services", "management consulting"],
    "law practice": ["legal services"],
    "legal services": ["law practice"],
    "hospital & health care": ["medical practice", "mental health care"],
    "medical practice": ["hospital & health care"],
    "construction": ["civil engineering", "architecture & planning"],
    "real estate": ["commercial real estate"],
    "retail": ["consumer goods", "apparel & fashion"],
    "restaurants": ["food & beverages", "hospitality"],
    "food & beverages": ["food production", "restaurants"],
    "management consulting": ["professional training & coaching"],
}


def free_tool_ok(tool):
    d = subprocess.run([deepline_exe(), "describe", tool], capture_output=True, text=True)
    return "Cost: Free" in d.stdout


def describe_cost(tool):
    """The 'Cost:' line from `deepline describe` (a free call), or None."""
    try:
        d = subprocess.run([deepline_exe(), "describe", tool], capture_output=True, text=True)
    except (OSError, DeeplineError):
        return None
    m = re.search(r"^Cost:\s*(.+)$", d.stdout or "", re.M)
    return m.group(1).strip() if m else None


def split_location(loc):
    """'san francisco, california, united states' -> ('united states', 'california'); 1 part -> (country, None)."""
    if not loc:
        return None, None
    parts = [p.strip().lower() for p in str(loc).split(",") if p.strip()]
    if not parts:
        return None, None
    return parts[-1], (parts[-2] if len(parts) >= 2 else None)


def band_from_count(ec):
    """employee_count band top (10, 50 …) or a headcount (742) -> band id."""
    if ec in (None, ""):
        return None
    try:
        n = int(float(ec))
    except (TypeError, ValueError):
        return None
    if n in BAND_BY_EC:
        return BAND_BY_EC[n][0]
    for b in BANDS:
        if n >= b[1] and (b[2] is None or n <= b[2]):
            return b[0]
    return None


def band_from_range(text):
    """'501-1000', '501-1,000 employees', '10,001+' -> band id (None if it doesn't line up with a band)."""
    if not text:
        return None
    s = re.sub(r"employees?", "", str(text), flags=re.I).strip()
    try:
        lo, hi = parse_size_value(s)
    except PlanError:
        return None
    for b in BANDS:
        if b[1] == lo and b[2] == hi:
            return b[0]
    return band_from_count(lo) if hi is None else None


def anchor_from_row(domain, row):
    country, state = split_location(row.get("location"))
    return {"domain": domain, "found": True, "name": row.get("company_name"), "industry": row.get("industry"),
            "size_band": band_from_count(row.get("employee_count")), "table_size_band": band_from_count(row.get("employee_count")),
            "size_source": "free table", "location": row.get("location"), "country": country, "state": state,
            "founded": row.get("year_founded"), "linkedin": row.get("linkedin_url"),
            "funding_stage": None, "funding_total_usd": None, "last_funding_date": None, "sources": ["free table"]}


def missing_anchor(domain):
    return {"domain": domain, "found": False, "name": None, "industry": None, "size_band": None,
            "table_size_band": None, "size_source": None, "location": None, "country": None, "state": None,
            "founded": None, "linkedin": None, "funding_stage": None, "funding_total_usd": None,
            "last_funding_date": None, "sources": []}


def pick_match(key, matches):
    """Prefer the row whose normalized_domain is the key, then the largest (the tool sorts largest first)."""
    matches = [m for m in matches or [] if isinstance(m, dict)]
    exact = [m for m in matches if (m.get("normalized_domain") or "").lower() == key]
    return (exact or matches or [None])[0]


def anchor_gaps(a):
    """Fields worth paying to fill. A 1–10 band from the free table counts: it also means 'size unknown'."""
    gaps = [k for k in ("name", "industry", "country", "founded", "linkedin") if not a.get(k)]
    if not a.get("size_band") or (a.get("size_band") == "1-10" and a.get("size_source") == "free table"):
        gaps.append("size_band")
    return gaps


def lookup_anchors(domains):
    """Free: free_company_bulk_lookup (one call, ≤1,000 domains, exact match). Falls back to SQL on normalized_domain."""
    by = {}
    if free_tool_ok("free_company_bulk_lookup"):
        out = run_tool("free_company_bulk_lookup", {"domains": domains})
        for r in out.get("results") or []:
            m = pick_match((r.get("key") or "").lower(), r.get("matches"))
            if m:
                by[(r.get("key") or "").lower()] = m
    else:
        rows = run_sql("SELECT %s FROM companies WHERE normalized_domain IN (%s) ORDER BY employee_count DESC"
                       % (COLS, ", ".join(lit(d) for d in domains)))
        for r in rows:
            by.setdefault((r.get("normalized_domain") or "").lower(), r)
    return [anchor_from_row(d, by[d]) if d in by else missing_anchor(d) for d in domains]


def apply_identify(anchors, data):
    """Fill founded and size from crustdata_v3_company_identify basic_info (free). Its size range is newer than the
    free table's snapshot band, so it wins when they differ; both are kept."""
    for item in data or []:
        key = (item.get("matched_on") or "").lower()
        ms = [m for m in item.get("matches") or [] if isinstance(m, dict)]
        if not ms:
            continue
        bi = ((ms[0].get("company_data") or {}).get("basic_info") or {})
        for a in anchors:
            if a["domain"] != key:
                continue
            if not a.get("founded") and bi.get("year_founded"):
                a["founded"] = bi["year_founded"]
                a["sources"].append("crustdata identify: founded")
            band = band_from_range(bi.get("employee_count_range"))
            if band and band != a.get("size_band"):
                a["size_band"], a["size_source"] = band, "crustdata identify"
                a["sources"].append("crustdata identify: size")
            if not a.get("linkedin") and bi.get("professional_network_url"):
                a["linkedin"] = bi["professional_network_url"]
            if not a.get("name") and bi.get("name"):
                a["name"] = bi["name"]
    return anchors


def apply_limadata(a, out):
    c = (out or {}).get("company") or {}
    cat = c.get("categories") or {}
    if not a.get("name") and c.get("name"):
        a["name"] = c["name"]
    if not a.get("industry") and cat.get("industry"):
        a["industry"] = str(cat["industry"]).lower()
    emp = c.get("employees") or {}
    band = band_from_count(emp.get("employee_count")) or band_from_range(emp.get("employee_range"))
    if band and ("size_band" in anchor_gaps(a)):
        a["size_band"], a["size_source"] = band, "limadata"
    if not a.get("linkedin") and (c.get("linkedin") or {}).get("url"):
        a["linkedin"] = c["linkedin"]["url"]
    locs = c.get("locations") or c.get("location") or []
    if isinstance(locs, dict):
        locs = [locs]
    if not a.get("country") and isinstance(locs, list):
        for l in locs:
            if isinstance(l, dict) and (l.get("country") or l.get("country_name")):
                a["country"] = str(l.get("country") or l.get("country_name")).lower()
                a["state"] = a.get("state") or (str(l.get("state") or l.get("region") or "").lower() or None)
                break
    fy = c.get("founded") or c.get("year_founded") or c.get("founded_year")
    if not a.get("founded") and fy:
        a["founded"] = fy
    a["found"] = a["found"] or bool(c.get("name"))
    a["sources"].append("limadata")
    return a


def equity_stage(funding):
    """The latest equity round (seed, series_b …) from a funding block. Debt, secondary sales and grants say nothing
    about the stage, so they are skipped; falls back to the last round type."""
    ms = [m for m in funding.get("milestones") or [] if isinstance(m, dict)]
    ms.sort(key=lambda m: str(m.get("funding_date") or m.get("date") or ""), reverse=True)
    for m in ms:
        rt = str(m.get("round_type") or "").lower()
        if rt in VC_ROUNDS:
            return rt
    return funding.get("last_round_type")


def apply_funding(anchors, data):
    for item in data or []:
        key = (item.get("matched_on") or "").lower()
        ms = [m for m in item.get("matches") or [] if isinstance(m, dict)]
        if not ms:
            continue
        f = ((ms[0].get("company_data") or {}).get("funding") or {})
        for a in anchors:
            if a["domain"] == key:
                a["funding_stage"] = equity_stage(f)
                a["last_round_type"] = f.get("last_round_type")
                a["funding_total_usd"] = f.get("total_investment_usd")
                a["last_funding_date"] = f.get("last_fundraise_date")
                a["sources"].append("crustdata enrich: funding")
    return anchors


def display_name(a):
    """'Resend'; 'Anysphere (cursor.com)' when the name doesn't match the website."""
    name = a.get("name")
    if not name:
        return a["domain"]
    key = re.sub(r"[^a-z0-9]", "", name.lower())
    stem = re.sub(r"[^a-z0-9]", "", a["domain"].split(".")[0])
    return title(name) if (key and (key in stem or stem in key)) else "%s (%s)" % (title(name), a["domain"])


def short_names(anchors, limit=3):
    names = [display_name(a) for a in anchors]
    return ", ".join(names[:limit]) + (", …" if len(names) > limit else "")


def evidence_text(matching, total, what):
    """'5 of 6 showcased teams: computer software (Resend, Pinecone, Cursor, …)'."""
    return "%d of %d showcased teams: %s (%s)" % (len(matching), total, what, short_names(matching))


def histogram(anchors, key):
    """[{value, count, anchors:[names]}], most common first, then alphabetical; blank values left out."""
    groups = {}
    for a in anchors:
        v = a.get(key)
        if v in (None, ""):
            continue
        groups.setdefault(v, []).append(a)
    order = sorted(groups, key=lambda v: (-len(groups[v]), str(v)))
    return [{"value": v, "count": len(groups[v]), "anchors": [display_name(a) for a in groups[v]]}
            for v in order]


def covering_countries(anchors, share=ANCHOR_COUNTRY_SHARE):
    """The fewest countries (most common first) whose anchors reach `share` of ALL anchors (unknowns count against).
    Returns (countries, covered anchors) or ([], []) if no anchor has a country."""
    hist = histogram(anchors, "country")
    chosen, covered = [], []
    for h in hist:
        if covered and len(covered) >= share * len(anchors) - 1e-9:
            break
        chosen.append(h["value"])
        covered += [a for a in anchors if a.get("country") == h["value"]]
    return chosen, covered


def band_range(band_ids):
    """Smallest contiguous band range covering every anchor band -> dict(bands, label, spread_wide, core)."""
    idx = sorted({[b[0] for b in BANDS].index(x) for x in band_ids if x in BAND_BY_ID})
    if not idx:
        return None
    ids = [b[0] for b in BANDS]
    bands = ids[idx[0]: idx[-1] + 1]
    res = {"bands": bands, "label": band_span_label(bands), "spread_wide": len(bands) >= 4, "core": None}
    if res["spread_wide"]:
        # the narrowest window that still holds at least 80% of the anchors
        pos = sorted([ids.index(x) for x in band_ids if x in BAND_BY_ID])
        need = int(math.ceil(0.8 * len(pos)))
        best = None
        for i in range(len(pos) - need + 1):
            lo, hi = pos[i], pos[i + need - 1]
            if best is None or hi - lo < best[1] - best[0]:
                best = (lo, hi)
        if best and best[1] - best[0] + 1 < len(bands):
            core = ids[best[0]: best[1] + 1]
            res["core"] = {"bands": core, "label": band_span_label(core), "anchors": need}
    return res


def founded_floor(anchors):
    """Founded suggestion only when the anchors cluster clearly: enough of them have a year and every known year is
    2000 or later. The floor is the decade of the oldest one. Returns (floor year, known anchors) or (None, known)."""
    known = [a for a in anchors if isinstance(a.get("founded"), (int, float)) and not isinstance(a.get("founded"), bool)]
    if not anchors or len(known) < FOUNDED_MIN_KNOWN * len(anchors) or not known:
        return None, known
    oldest = int(min(a["founded"] for a in known))
    if oldest < 2000:
        return None, known
    return oldest // 10 * 10, known


def summarise_anchors(anchors):
    found = [a for a in anchors if a.get("found")]
    years = [int(a["founded"]) for a in found if a.get("founded")]
    return {
        "anchors": len(anchors), "found": len(found),
        "not_found": [a["domain"] for a in anchors if not a.get("found")],
        "industries": histogram(found, "industry"),
        "size_bands": [dict(h, label=BAND_BY_ID[h["value"]][4]) for h in histogram(found, "size_band")],
        "countries": histogram(found, "country"),
        "states": [dict(h, value="%s, %s" % (h["value"][0], h["value"][1]))
                   for h in histogram([dict(a, _st=(a.get("state"), a.get("country"))) for a in found
                                       if a.get("state")], "_st")],
        "founded": {"min": min(years) if years else None, "max": max(years) if years else None,
                    "known": len(years), "unknown": len(found) - len(years)},
        "funding_stages": histogram(found, "funding_stage"),
        "funding_known": sum(1 for a in found if a.get("funding_stage") or a.get("funding_total_usd")),
    }


def neighbour_counts(labels, countries, bands):
    """One free query: companies per industry label (anchor labels + their neighbours) inside the suggested market."""
    neigh = sorted({n for l in labels for n in INDUSTRY_NEIGHBOURS.get(l, []) if n not in labels})
    if not neigh:
        return {}, []
    conds = []
    if countries:
        conds.append(location_cond(countries))
    if bands:
        conds.append(size_cond(bands)[0])
    allv = list(labels) + neigh
    sql = ("SELECT industry, COUNT(DISTINCT %s) AS n FROM companies WHERE industry IN (%s)%s GROUP BY industry"
           % (COMPANY_KEY, ", ".join(lit(v) for v in allv), "".join(" AND " + c for c in conds)))
    rows = run_sql(sql)
    return {r.get("industry") or r.get("INDUSTRY"): int(r.get("n") or r.get("N") or 0) for r in rows}, neigh


def pick_neighbours(labels, counts, neigh):
    """Neighbours that are real labels with a meaningful count: ≥ NEIGHBOUR_MIN and ≥ NEIGHBOUR_SHARE of the anchor
    labels' own total in the same market."""
    base = sum(counts.get(l, 0) for l in labels)
    out = []
    for n in neigh:
        c = counts.get(n, 0)
        if c >= NEIGHBOUR_MIN and c >= NEIGHBOUR_SHARE * base:
            near = [l for l in labels if n in INDUSTRY_NEIGHBOURS.get(l, [])]
            out.append({"label": n, "count": c, "inferred": True, "confidence": "low",
                        "why": "Close to %s; %s companies in the suggested market, but no showcased team is filed "
                               "here." % (human_list(near), format(c, ","))})
    return sorted(out, key=lambda x: -x["count"])


def suggest_filters(anchors, neighbours=None):
    """Suggested filters in the plan's filter shape, each with evidence and inferred: true."""
    found = [a for a in anchors if a.get("found")]
    n = len(found)
    sugg, notes = [], []
    if not n:
        return sugg, ["No anchor was found, so nothing can be suggested."]
    countries, covered = covering_countries(found)
    if countries:
        sugg.append({"id": "f-location", "field": "location", "mode": "include", "values": countries,
                     "label": human_list(countries), "inferred": True, "confidence": "high",
                     "evidence": evidence_text(covered, n, human_list(countries))})
        unknown = [a for a in found if not a.get("country")]
        if unknown:
            notes.append("No country on file for %s." % short_names(unknown, 6))
    ind = histogram(found, "industry")
    if ind:
        labels = [h["value"] for h in ind]
        parts = ["%d %s (%s)" % (h["count"], h["value"], short_names([a for a in found if a.get("industry") == h["value"]]))
                 for h in ind]
        top = [a for a in found if a.get("industry") == labels[0]]
        ev = evidence_text(top, n, labels[0])
        if len(ind) > 1:
            ev += "; also " + "; ".join(parts[1:])
        f = {"id": "f-industry", "field": "industry", "mode": "include", "values": labels,
             "label": human_list(labels), "inferred": True, "confidence": "high" if len(top) >= 0.5 * n else "medium",
             "evidence": ev}
        if neighbours:
            f["neighbours"] = neighbours
        sugg.append(f)
        blank = [a for a in found if not a.get("industry")]
        if blank:
            notes.append("No industry on file for %s." % short_names(blank, 6))
    br = band_range([a["size_band"] for a in found if a.get("size_band")])
    if br:
        sized = [a for a in found if a.get("size_band")]
        ev = evidence_text(sized, n, "%s employees" % br["label"])
        ev += " — " + "; ".join("%s %s" % (display_name(a), BAND_BY_ID[a["size_band"]][4])
                                for a in sorted(sized, key=lambda a: BAND_BY_ID[a["size_band"]][1]))
        f = {"id": "f-size", "field": "size", "mode": "include", "values": br["bands"], "label": "%s employees" % br["label"],
             "inferred": True, "confidence": "medium" if br["spread_wide"] else "high", "evidence": ev}
        if br["spread_wide"]:
            f["note"] = ("The showcased teams spread wide (%s)." % br["label"]) + (
                " %d of %d sit in %s, a tighter option." % (br["core"]["anchors"], len(sized), br["core"]["label"])
                if br["core"] else "")
            notes.append(f["note"])
        moved = [a for a in sized if a.get("table_size_band") and a["table_size_band"] != a["size_band"]]
        if moved:
            notes.append("Newer headcount than the free table for %s. The suggestion uses the newer band; the funnel "
                         "still counts each company by the table's band." % ", ".join("%s (%s → %s)" % (
                             display_name(a), BAND_BY_ID[a["table_size_band"]][4], BAND_BY_ID[a["size_band"]][4])
                             for a in moved))
        sugg.append(f)
    floor, known = founded_floor(found)
    if floor:
        sugg.append({"id": "f-founded", "field": "founded", "mode": "exclude", "values": [None, floor - 1],
                     "label": "Founded before %d" % floor, "inferred": True, "confidence": "medium",
                     "evidence": evidence_text(known, n, "founded %d–%d" % (min(int(a["founded"]) for a in known),
                                                                         max(int(a["founded"]) for a in known))),
                     "note": "An Exclude, so companies with no founding year on file (about a third of mid-size "
                             "firms) are kept."})
    elif known and len(known) < len(found):
        notes.append("No founded filter: only %d of %d anchors have a year, or the years don't cluster."
                     % (len(known), len(found)))
    return sugg, notes


def funding_assumption(anchors, price_text=None):
    """An assumptions[] entry when the anchors look venture-backed (or a note that it wasn't measured)."""
    found = [a for a in anchors if a.get("found")]
    with_f = [a for a in found if a.get("funding_stage") or a.get("funding_total_usd")]
    price = price_text or "see `deepline describe prebuilt/company-search`"
    how = ("Free data can't measure funding: the free company table has no funding column. The paid route is "
           "prebuilt/company-search with funding_rounds (Deepline: %s)." % price)
    if not with_f:
        return None, "Funding wasn't checked. Re-run with --enrich to see whether the showcased teams are venture-backed."
    vc = [a for a in with_f if str(a.get("funding_stage") or "").lower() in VC_ROUNDS or (a.get("funding_total_usd") or 0) > 0]
    if len(vc) * 2 < len(found):
        return None, "%d of %d anchors show venture funding; not enough to assume it." % (len(vc), len(found))
    stages = histogram(vc, "funding_stage")
    return {"text": "Your buyers are venture-backed startups and scale-ups.",
            "evidence": evidence_text(vc, len(found), "venture-backed, latest equity rounds %s" % ", ".join(
                "%s ×%d" % (h["value"].replace("_", " "), h["count"]) for h in stages)),
            "inferred": True, "measure": how,
            "unknown": [display_name(a) for a in found if a not in with_f] or None}, None


def merge_anchor_plan(plan, suggestions, assumptions, with_neighbours=False):
    """Merge suggested filters into a plan. A user's confirmed filter (inferred false) on the same field is never
    dropped; an earlier suggestion (inferred true) on the same field and mode is replaced and listed in changes[]."""
    new = json.loads(json.dumps(plan))
    filters, changes = new.setdefault("filters", []), []
    ids = {f.get("id") for f in filters}
    for s in suggestions:
        s = dict(s)
        if s.get("neighbours") is not None:
            neigh = s.pop("neighbours")
            if with_neighbours and neigh:
                s["values"] = s["values"] + [x["label"] for x in neigh]
                s["evidence"] += "; plus inferred neighbours %s (low confidence)" % human_list([x["label"] for x in neigh])
        s.pop("confidence", None)
        same = [f for f in filters if f.get("field") == s["field"] and not is_proposed_filter(f)]
        confirmed = [f for f in same if f.get("inferred") is False or (f.get("inferred") is None and not f.get("evidence"))]
        if confirmed and same_values(confirmed[0].get("values") or [], s["values"]) \
                and confirmed[0].get("mode") == s["mode"]:
            changes.append({"action": "agrees", "field": s["field"], "id": confirmed[0]["id"],
                            "values": s["values"], "evidence": s["evidence"]})
            continue
        if confirmed:
            changes.append({"action": "kept", "field": s["field"], "id": confirmed[0]["id"],
                            "kept_values": confirmed[0].get("values"), "suggested_values": s["values"],
                            "reason": "Your confirmed filter stays; the anchors suggest %s. Ask before changing it."
                                      % (s.get("label") or s["values"])})
            continue
        repl = [f for f in same if f.get("mode") == s["mode"]] or same
        if repl:
            old = repl[0]
            s["id"] = old["id"]
            filters[filters.index(old)] = s
            changes.append({"action": "replaced", "field": s["field"], "id": old["id"], "old_values": old.get("values"),
                            "old_label": old.get("label"), "new_values": s["values"],
                            "reason": "An earlier suggestion (inferred) replaced by the showcased-teams evidence."})
        else:
            sid, i = s["id"], 2
            while sid in ids:
                sid, i = "%s-%d" % (s["id"], i), i + 1
            s["id"] = sid
            ids.add(sid)
            # keep the plan's natural order: location, industry, size, founded first, other filters after
            order = ["location", "industry", "size", "founded"]
            pos = len(filters)
            for k, f in enumerate(filters):
                if f.get("field") not in order or order.index(f["field"]) > order.index(s["field"]):
                    pos = k
                    break
            filters.insert(pos, s)
            changes.append({"action": "added", "field": s["field"], "id": sid, "new_values": s["values"]})
    inds = [f for f in filters if f.get("field") == "industry" and f.get("mode") == "include" and not is_proposed_filter(f)]
    if inds:
        allowed = set(v.lower() for f in inds for v in f.get("values") or [])
        for seg in new.get("segments") or []:
            if seg.get("by") == "industry" and not allowed & set(str(v).lower() for v in seg.get("values") or []):
                changes.append({"action": "check_segment", "segment": seg.get("name"),
                                "reason": "None of its industries is in the industry filter any more, so it will "
                                          "count 0. Re-cut the segments around the new industries."})
    have = {a.get("text") for a in new.get("assumptions") or []}
    for a in assumptions:
        if a["text"] not in have:
            new.setdefault("assumptions", []).append(a)
            changes.append({"action": "added_assumption", "text": a["text"]})
    validate(new)
    return new, changes


def anchors(domains=None, names=None, plan=None, enrich=False, funding=True, spent=0.0, threshold=THRESHOLD_USD,
            with_neighbours=False):
    doms = []
    for d in domains or []:
        nd = normalize_domain(d)
        if nd not in doms:
            doms.append(nd)
    resolved = []
    if names:
        resolved = resolve_names(names)
        for r in resolved:
            if r.get("confidence") == "likely" and r["domain_guess"] not in doms:
                doms.append(r["domain_guess"])
    if not doms:
        raise PlanError("anchors needs --domains a.com,b.com (or --names that resolve to a domain)")
    anc = lookup_anchors(doms)
    errors = {}
    # Free second source for founded year and a newer size range.
    if free_tool_ok("crustdata_v3_company_identify"):
        for i in range(0, len(doms), 25):
            try:
                apply_identify(anc, run_tool("crustdata_v3_company_identify",
                                             {"domains": doms[i:i + 25], "fields": ["basic_info"]}))
            except DeeplineError as e:
                errors["crustdata_identify"] = str(e)[:200]
    else:
        errors["crustdata_identify"] = "not listed as free right now; skipped"
    quote = None
    if enrich:
        gaps = [a for a in anc if anchor_gaps(a) and set(anchor_gaps(a)) - {"founded"}]
        est = round(LIMADATA_USD * len(gaps) + (CRUST_FUNDING_USD * len(anc) if funding else 0), 4)
        quote = {"what": "limadata_enrich_company for %d anchor(s) with gaps%s" % (
                     len(gaps), ", crustdata_v3_company_enrich funding for %d" % len(anc) if funding else ""),
                 "est_usd": est,
                 "unit_price": {"limadata_enrich_company": "$%.3f per call" % LIMADATA_USD,
                                "crustdata_v3_company_enrich (funding)": "about $%.2f per matched company (measured)"
                                                                         % CRUST_FUNDING_USD}}
        ok, room = gate(est, spent, threshold)
        if not ok:
            return over_threshold(quote, spent, threshold)
        for a in gaps:
            if cost() + LIMADATA_USD > room + 1e-9:
                errors.setdefault("limadata", "stopped: would pass the threshold")
                break
            try:
                apply_limadata(a, run_tool("limadata_enrich_company", {"domain": a["domain"]}, allow_usd=0.05))
            except DeeplineError as e:
                errors["limadata:" + a["domain"]] = str(e)[:200]
        if funding:
            unit = CRUST_FUNDING_USD * 1.25
            for i in range(0, len(doms), 25):
                chunk = doms[i:i + 25]
                if cost() + unit * len(chunk) > room + 1e-9:
                    errors["funding"] = "stopped: would pass the threshold"
                    break
                try:
                    apply_funding(anc, run_tool("crustdata_v3_company_enrich", {"domains": chunk, "fields": ["funding"]},
                                                allow_usd=unit * len(chunk)))
                except DeeplineError as e:
                    errors["funding"] = str(e)[:200]
    summary = summarise_anchors(anc)
    countries, _ = covering_countries([a for a in anc if a.get("found")])
    br = band_range([a["size_band"] for a in anc if a.get("found") and a.get("size_band")])
    labels = [h["value"] for h in summary["industries"]]
    neighbours = []
    if labels:
        counts_by, neigh = neighbour_counts(labels, countries, br["bands"] if br else None)
        neighbours = pick_neighbours(labels, counts_by, neigh)
        summary["industry_counts_in_market"] = {l: counts_by.get(l) for l in labels} if counts_by else None
    sugg, notes = suggest_filters(anc, neighbours)
    assumption, fnote = funding_assumption(anc, describe_cost("prebuilt/company-search"))
    if fnote:
        notes.append(fnote)
    res = {"anchors": anc, "summary": summary, "suggested_filters": sugg,
           "assumptions": [assumption] if assumption else [], "notes": notes, "errors": errors,
           "resolved_names": resolved or None, "quote": quote, "cost_usd": cost()}
    unsure = [r for r in resolved if r.get("confidence") != "likely"]
    if unsure:
        notes.insert(0, "Left out until you confirm a domain (pass it with --domains): %s." % "; ".join(
            "%s (%s)" % (r["name"], r.get("check_because")) for r in unsure))
    if plan is not None:
        merged, changes = merge_anchor_plan(plan, sugg, res["assumptions"], with_neighbours)
        merged["anchors"] = {"domains": doms, "summary": {k: summary[k] for k in ("anchors", "found", "not_found")}}
        res["merged_plan"], res["changes"] = merged, changes
    res["cost_usd"] = cost()
    return res


# ---------------------------------------------------------------- site-logos (find the showcased companies)

LOGO_HINT = re.compile(r"logo|brand|client|customer|partner|trusted|featured|press|sponsor|case[-_ ]?stud", re.I)
NOT_LOGO = re.compile(r"favicon|apple-touch|og[-_]?image|twitter[-_]?card|hero|banner|avatar|headshot|"
                      r"background|sprite|spinner|placeholder|icon-?\d|arrow|chevron", re.I)
FILENAME_NOISE = {"logo", "logos", "img", "image", "images", "icon", "icons", "svg", "png", "jpg", "jpeg", "webp",
                  "gif", "color", "colour", "white", "black", "dark", "light", "mono", "monochrome", "grey", "gray",
                  "wordmark", "mark", "small", "large", "sm", "lg", "md", "full", "horizontal", "vertical", "inverse",
                  "inverted", "client", "clients", "customer", "customers", "partner", "partners", "brand", "brands",
                  "company", "asset", "assets", "final", "new", "old", "v", "x", "min", "default", "original",
                  "trusted", "by", "featured", "strip", "grid", "media", "static", "uploads", "cdn"}
ALT_NOISE = re.compile(r"\b(company |brand |client |customer |partner )?logo(type|mark)?s?\b|\bwordmark\b|"
                       r"\b(the )?(brand|company) mark\b|\bimage of\b|\bicon\b", re.I)
SITE_LOGO_SHOT_USD = 0.001     # contextdev_get_web_screenshot, describe: observed $0.001 avg / max per call
SITE_LOGO_IMAGES_USD = 0.001   # contextdev_get_web_scrape_images: $0.0007 observed per page (worst case reserved)


def clean_alt(text):
    """'Resend logo' -> 'Resend'; 'Logo of Acme Inc.' -> 'Acme Inc.'; '' or generic -> None."""
    if not text:
        return None
    s = re.sub(r"^\s*(logo|image|picture)\s+(of|for)\s+", "", str(text), flags=re.I)
    s = ALT_NOISE.sub(" ", s)
    s = re.sub(r"[\s\-–|:]+$", "", re.sub(r"^[\s\-–|:]+", "", re.sub(r"\s+", " ", s))).strip()
    if not s or len(s) > 60 or not re.search(r"[A-Za-z]", s) or s.lower() in FILENAME_NOISE:
        return None
    return s


def name_from_filename(url):
    """'/logos/resend.svg' -> 'resend'; '/img/acme-corp-logo-white@2x.png' -> 'acme corp'; '/assets/logo-3.svg' -> None."""
    if not url or str(url).startswith("data:"):
        return None
    path = re.sub(r"[?#].*$", "", str(url)).rstrip("/")
    base = path.rsplit("/", 1)[-1]
    base = re.sub(r"\.(svg|png|jpe?g|webp|gif|avif)$", "", base, flags=re.I)
    base = re.sub(r"@\d+x$", "", base)
    toks = [t for t in re.split(r"[-_.\s+]+|%20", base.lower()) if t]
    keep = [t for t in toks if t not in FILENAME_NOISE and not re.fullmatch(r"\d+(x\d+)?|[0-9a-f]{8,}|w\d+|h\d+", t)]
    if not keep or not any(re.search(r"[a-z]{2,}", t) for t in keep):
        return None
    return " ".join(keep)


def svg_texts(svg):
    """Text a logo SVG carries: <title>, <text>/<tspan>, aria-label. Regex only; the markup is never executed."""
    if not svg:
        return []
    out = []
    for pat in (r"<title[^>]*>(.*?)</title>", r"<text[^>]*>(.*?)</text>", r"aria-label=\"([^\"]+)\"",
                r"aria-label='([^']+)'"):
        for m in re.findall(pat, svg, flags=re.I | re.S):
            t = clean_alt(re.sub(r"<[^>]+>", " ", m))
            if t and t not in out:
                out.append(t)
    return out


def domain_from_href(href, seller):
    if not href:
        return None
    try:
        d = normalize_domain(href)
    except PlanError:
        return None
    if seller and (d == seller or d.endswith("." + seller)):
        return None
    if any(d == p or d.endswith("." + p) for p in PLATFORM_DOMAINS):
        return None
    return d


def seller_stems(seller):
    stem = (seller or "").split(".")[0]
    return {stem} | ({stem[3:]} if stem.startswith("try") and len(stem) > 6 else set()) | (
        {stem[:-2]} if stem.endswith("hq") else set()) | ({stem[3:]} if stem.startswith("get") and len(stem) > 6 else set())


def is_own_brand(name, url, seller):
    """The seller's own logo: its name or file name matches the domain stem (try/get prefixes allowed)."""
    stems = {s for s in seller_stems(seller) if len(s) >= 4}
    hay = (" ".join([name or "", name_from_filename(url) or "", str(url or "").rsplit("/", 1)[-1]])).lower().replace(" ", "")
    return any(s in hay for s in stems) or any(len(t) >= 4 and t in stems for t in re.split(r"[^a-z0-9]+", hay))


def is_logo_like(img):
    """A logo strip / customer image: 'logo' etc. in src, alt, class or title, or an SVG/inline image that isn't
    a favicon, hero or background."""
    blob = " ".join(str(img.get(k) or "") for k in ("src", "alt", "class", "className", "title", "id", "parent",
                                                    "context", "ariaLabel", "aria-label"))
    if NOT_LOGO.search(blob):
        return False
    if img.get("element") in ("link", "meta", "background"):
        return False
    if LOGO_HINT.search(blob):
        return True
    return bool(re.search(r"\.svg(\?|$)", str(img.get("src") or ""), re.I)) or img.get("type") in ("svg", "inline")


def candidates_from_image(img, seller=None, svg=None):
    """Candidate names from one image's own signals, each tagged with its source."""
    src = img.get("src") or img.get("url")
    out = []
    for key in ("alt", "title", "ariaLabel", "aria-label"):
        n = clean_alt(img.get(key))
        if n:
            out.append({"name": n, "source": "alt" if key == "alt" else "title" if key == "title" else "aria"})
    for n in svg_texts(svg or img.get("svg") or img.get("content") or img.get("html") or ""):
        out.append({"name": n, "source": "svg"})
    n = name_from_filename(src)
    if n:
        out.append({"name": n, "source": "filename"})
    d = domain_from_href(img.get("href") or img.get("link") or img.get("parentHref"), seller)
    if d:
        out.append({"name": d.split(".")[0], "domain": d, "source": "link"})
    seen, uniq = {}, []
    for c in out:
        k = re.sub(r"[^a-z0-9]", "", c["name"].lower())
        if not k or is_own_brand(c["name"], None, seller):
            continue
        if k in seen:  # the same name again: keep one entry, but a link's domain still counts
            e = seen[k]
            if c.get("domain") and not e.get("domain"):
                e["domain"] = c["domain"]
            if c["source"] not in e["source"].split("|"):
                e["source"] += "|" + c["source"]
            continue
        seen[k] = dict(c, image_url=src)
        uniq.append(seen[k])
    return uniq


TLD_RANK = {"com": 3, "io": 2, "ai": 2, "co": 1, "dev": 1, "app": 1}


def rank_name_matches(name, matches, industry=None):
    """Free-table rows for a logo name, best first: the domain stem equals the name, 51+ employees (a namesake is
    usually tiny), filed under the industry most of the other logos share (when given), a common TLD, then larger."""
    key = re.sub(r"[^a-z0-9]", "", name.lower())

    def score(m):
        dom = (m.get("normalized_domain") or "").lower()
        stem = re.sub(r"[^a-z0-9]", "", dom.split(".")[0]) if dom else ""
        return (stem == key, (m.get("employee_count") or 0) >= 200, bool(industry) and m.get("industry") == industry, bool(dom),
                TLD_RANK.get(dom.rsplit(".", 1)[-1], 0) if "." in dom else 0, m.get("employee_count") or 0)
    return sorted([m for m in matches or [] if isinstance(m, dict)], key=score, reverse=True)


def name_guess(name, matches, industry=None):
    """One guess per name with a confidence: 'likely' only when a single row's domain stem equals the name, or the
    best one is filed under the shared industry; otherwise 'check' with the reason."""
    key = re.sub(r"[^a-z0-9]", "", name.lower())
    ranked = rank_name_matches(name, matches, industry)
    best = ranked[0] if ranked else None
    stem_eq = [m for m in ranked if re.sub(r"[^a-z0-9]", "", (m.get("normalized_domain") or "").split(".")[0]) == key]
    why = None
    if not best or not best.get("normalized_domain"):
        why = "no company with this exact name and a website in the free table"
    elif not stem_eq:
        why = "no website matches the name; the best row is %s" % best.get("normalized_domain")
    elif industry and best.get("industry") != industry and (best.get("employee_count") or 0) < 1000:
        why = "filed under %s (%s) while most logos are %s: could be a namesake" % (
            best.get("industry") or "no industry", size_label(best.get("employee_count")), industry)
    elif len(stem_eq) > 1 and not ((best.get("employee_count") or 0) >= 50 and all(
            (m.get("employee_count") or 0) < best["employee_count"] for m in stem_eq[1:])) \
            and not (industry and sum(1 for m in stem_eq if m.get("industry") == industry) == 1):
        why = "%d websites match the name (%s)" % (len(stem_eq), ", ".join(m["normalized_domain"] for m in stem_eq[:4]))
    return {"name": name, "domain_guess": (best or {}).get("normalized_domain"), "guess": True,
            "confidence": "check" if why else "likely", "check_because": why,
            "matched_name": (best or {}).get("company_name"), "industry": (best or {}).get("industry"),
            "alternatives": [m.get("normalized_domain") for m in ranked[1:4] if m.get("normalized_domain")]}


def resolve_names(names):
    """Free: names -> domain guesses via free_company_bulk_lookup company_names (exact name, case-insensitive).
    Logos on one page tend to share an industry, so the most common industry among the first picks breaks ties."""
    names = [n for n in dict.fromkeys(str(x).strip() for x in names) if n]
    if not names:
        return []
    if not free_tool_ok("free_company_bulk_lookup"):
        return [{"name": n, "domain_guess": None, "guess": True, "confidence": "check",
                 "check_because": "free lookup unavailable"} for n in names]
    out = run_tool("free_company_bulk_lookup", {"company_names": names[:1000]})
    by = {(r.get("key") or "").lower(): r.get("matches") for r in out.get("results") or []}
    first = [rank_name_matches(n, by.get(n.lower())) for n in names]
    inds = histogram([{"industry": r[0].get("industry"), "domain": n} for n, r in zip(names, first) if r], "industry")
    shared = inds[0]["value"] if inds and inds[0]["count"] >= 2 and inds[0]["count"] * 2 >= len(names) else None
    return [name_guess(n, by.get(n.lower()), shared) for n in names]


def safe_name(text):
    return re.sub(r"[^a-z0-9]+", "-", str(text).lower()).strip("-")[:60] or "page"


def site_logos(url, pages=None, out_dir=None, slices=2, spent=0.0, threshold=THRESHOLD_USD, fetch_svgs=True):
    if not re.match(r"^https?://", url or ""):
        url = "https://" + (url or "")
    seller = normalize_domain(url)
    base = re.match(r"^(https?://[^/]+)", url).group(1)
    urls = [url] + [p if p.startswith("http") else base + "/" + p.lstrip("/") for p in (pages or [])]
    out_dir = out_dir or "site-logos"
    os.makedirs(os.path.join(out_dir, "logos"), exist_ok=True)
    est = round(len(urls) * (SITE_LOGO_IMAGES_USD + SITE_LOGO_SHOT_USD * (1 + max(0, slices))), 4)
    quote = {"what": "Images and screenshots of %d page(s)" % len(urls), "est_usd": est,
             "unit_price": {"contextdev_get_web_scrape_images": "observed $0.0007 per page",
                            "contextdev_get_web_screenshot": "observed $0.001 avg per call"}}
    ok, room = gate(est, spent, threshold)
    if not ok:
        return over_threshold(quote, spent, threshold)
    cands, shots, logo_files, needs_vision, errors = [], [], [], [], {}
    for u in urls:
        slug = safe_name(re.sub(r"^https?://", "", u).replace(seller, "").strip("/") or "home")
        try:
            imgs = run_tool("contextdev_get_web_scrape_images", {"url": u}, allow_usd=0.01).get("images") or []
        except DeeplineError as e:
            errors["images:" + u] = str(e)[:200]
            imgs = []
        for i, img in enumerate(imgs):
            if not is_logo_like(img) or is_own_brand(clean_alt(img.get("alt")), img.get("src"), seller):
                continue
            src = img.get("src") or ""
            ext = (re.search(r"\.(svg|png|jpe?g|webp|gif|avif)(\?|$)", src, re.I) or [None, "img"])[1].lower()
            path = os.path.join(out_dir, "logos", "%s-%02d-%s.%s" % (slug, i, safe_name(name_from_filename(src) or "logo"), ext))
            data = download(src, path) if fetch_svgs else None
            if data is not None:
                logo_files.append(os.path.abspath(path))
            svg = data.decode("utf-8", "replace") if (data and ext == "svg") else None
            found = candidates_from_image(img, seller, svg)
            for c in found:
                c["page"] = u
            cands += found
            if not found:
                needs_vision.append({"image_url": src, "page": u,
                                     "file": os.path.abspath(path) if data is not None else None})
        for k in range(-1, max(0, slices)):
            payload = {"directUrl": u, "handleCookiePopup": True}
            if k < 0:
                payload["fullScreenshot"] = "true"
                name = "%s.png" % slug
            else:
                payload["scrollOffset"] = k * 1080
                name = "%s-part%d.png" % (slug, k + 1)
            if cost() + SITE_LOGO_SHOT_USD * 2 > room + 1e-9:
                errors["screenshot"] = "stopped: would pass the threshold"
                break
            try:
                shot = run_tool("contextdev_get_web_screenshot", payload, allow_usd=0.01)
            except DeeplineError as e:
                errors["screenshot:%s:%s" % (u, name)] = str(e)[:200]
                continue
            path = os.path.join(out_dir, name)
            if download(shot.get("screenshot"), path, limit=25_000_000) is not None:
                shots.append({"path": os.path.abspath(path), "page": u, "width": shot.get("width"),
                              "height": shot.get("height"), "kind": "full page" if k < 0 else "viewport slice %d" % (k + 1)})
            else:
                errors["download:" + name] = "screenshot URL didn't download"
    # one free lookup for every distinct name that has no link domain
    names = [c["name"] for c in cands if not c.get("domain")]
    guesses = {r["name"].lower(): r for r in resolve_names(names)} if names else {}
    merged = {}
    for c in cands:
        g = guesses.get(c["name"].lower()) or {}
        key = c.get("domain") or g.get("domain_guess") or re.sub(r"[^a-z0-9]", "", c["name"].lower())
        e = merged.setdefault(key, {"name": c["name"], "domain_guess": c.get("domain") or g.get("domain_guess"),
                                    "guess": True, "sources": [], "image_url": c.get("image_url"),
                                    "alternatives": g.get("alternatives") or [], "matched_name": g.get("matched_name"),
                                    "industry": g.get("industry")})
        for src_ in c["source"].split("|"):
            if src_ not in e["sources"]:
                e["sources"].append(src_)
    candidates = [dict(v, source="|".join(v.pop("sources"))) for v in merged.values()]
    return {"seller": seller, "pages": urls, "candidates": candidates, "screenshots": shots,
            "logo_images": logo_files, "needs_vision": needs_vision, "errors": errors, "quote": quote,
            "note": ("Every domain is a guess from the free table's exact-name match; confirm it. %d logo image(s) "
                     "carry no readable name: read the screenshots (and the saved logo files) with vision, then run "
                     "`anchors --names \"A,B\"` or `anchors --domains`." % len(needs_vision)),
            "cost_usd": cost()}
