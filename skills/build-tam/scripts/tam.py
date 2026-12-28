#!/usr/bin/env python3
"""Build TAM filter engine: size a TAM from Deepline's FREE company table.

Counting, sampling and bad-fit search use `free_simple_company_search` ($0).
Paid steps (`verify`, `competitors`) never ask per step: they run unless the
whole run would pass a threshold (default $10, or the last `--threshold T`). The
run folder (the plan's folder, or `--run DIR`) keeps a spend ledger that every
paid command shares, one at a time; `--spent X` can only raise its total, e.g.
after a play. If what the run spent + the estimate > T the
command refuses and prints a quote, so Claude can ask once. While running, it
stops before any call that could pass T. Free tools (`discolike_count`,
`hunter_discover`) are checked with `deepline describe` first.

Usage (run with `python3 -I tam.py ...`):
  compile    PLAN                         SQL WHERE clause per funnel step (offline)
  explain    PLAN                         plain-English filter lines for the chat (offline)
  counts     PLAN                         funnel + segment + category counts (1 query)
  catalog    PLAN                         field options with counts for the page (4 queries)
  page       PLAN [--no-catalog] [--crosscheck] [--budget-from F | --spent X --threshold T] [--out F]
                                          ready-to-write tam/current (counts + catalog, data_note, company,
                                          proposed rows; --crosscheck recomputes DiscoLike on every run, only
                                          when plan.crosscheck.discolike.category is set; --out writes the bare doc)
  scenarios  PLAN (--for UPDATED_AT | --from tam-current.json) [--out F] [--cap 25]
                                          AFTER page is written: preloaded page states for likely clicks
                                          (exclude:<cat>, remove:<id>, flip:<id>) -> {scenarios, scenarios_for}
  apply-update PLAN PAYLOAD.json [--out PLAN]
                                          map a tam_update_filters payload onto the plan, keeping its labels
  sample     PLAN [--n 6] [--seed S] [--for T] [--enrich [--judge llm|none] [--workers 8]]
                                          a few accounts of the final TAM; --enrich adds logo (96px PNG data: URI),
                                          homepage_text and a one-line summary (ai_inference, default --judge llm;
                                          --judge none leaves it to Claude), about $0.008/row
  examples   PLAN [--per 5] [--seed S] [--keep-no-website] [--enrich [--judge llm|none]]
                                          random accounts per segment, incl. "Other" (with estimated filters:
                                          only the latest pool, accounts that passed every check)
  estimate   PLAN --check checks/SPEC.json [--per 100] [--seed S] [--apply] [--pool 24] [--fresh-max 300]
             [--spent X] [--threshold T] [--out F]
                                          paid per-row check on a stratified sample (rows without a website
                                          included) -> per-segment and total estimate with 95% intervals;
                                          --apply adds it to the plan as an `estimated` filter. With an
                                          estimated filter already in the plan it is measured GIVEN it
                                          (conditional_on): sampled from its pool, topped up with fresh rows
                                          that pass the earlier checks
  badfits    PLAN [--per 3] [--seed S]    likely bad-fit candidates with prefilled flags
  starter    PLAN --rows N --out F.csv [--verify [--reader R] [--judge llm]] [--spent X] [--threshold T]
                                          row pull of the final TAM: free, plus the estimated filter's check per
                                          drawn row and, with --verify, homepage reads + standing rules
  crosscheck PLAN [--with-total]          second-source total from discolike_count (free)
  competitors PLAN [--domain D] [--sources contextdev,hunter,buyercaddy] [--spent X]
                                          seller's competitors -> plan.lookalike_domains (~$0.008)
  lookalikes PLAN [--domain D]            free-only competitors (hunter_discover)
  preview-category PLAN CAT [--save]      exact effect of excluding a category, with a sample (1-2 queries); --save
                                          stores preview, examples (5 from the current TAM), removes, removes_status
  misfit-scan PLAN --seller "WHAT, TO WHOM" [--n 200] [--seed S] [--judge llm|none] [--spent X] [--threshold T] [--out F]
                                          random sample of the current TAM (with estimated filters: the latest
                                          pool, topped up to ~60 when smaller) judged against the seller (ai_inference,
                                          25 per call, about $0.001/call) -> plainly named groups that wouldn't buy,
                                          with examples and a suggested rule; --judge none returns the rows only
  verify     PLAN --from F.json [--reader contextdev|deepseek|exa] [--judge llm] [--limit N] [--spent X] [--out F]
                                          read homepages to confirm or downgrade flags (~$0.001/page)
  anchors    --domains a.com,b.com [--names "A,B"] [--plan PLAN] [--out PLAN2] [--enrich [--no-funding]]
             [--with-neighbours] [--spent X]
                                          ICP from the companies a seller showcases: look them up (free), summarise
                                          what they share, suggest filters; --plan merges them (never drops your
                                          confirmed filters). --enrich fills gaps (limadata $0.028) and funding
                                          (crustdata ~$0.08 per company)
  site-logos --url URL [--pages /customers,/case-studies] --out DIR [--slices 2] [--spent X]
                                          logo/customer images on a seller's pages: names from alt, title, SVG text,
                                          file name, link; full-page + slice screenshots saved for vision (~$0.002/page)

PLAN is a JSON file; see examples/office-coffee.json and ENGINE.md.
Every command prints JSON on stdout with a `cost_usd` field.
Needs the Deepline CLI on PATH (or DEEPLINE_BIN) and a signed-in workspace.
"""
import datetime
import json
import os
import sys

# `python3 -I` leaves this folder off the path; no .pyc files are written into the skill folder
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import tam_core  # noqa: E402
from tam_core import (
    BATCH_COLUMNS, DeeplineError, PlanError, RULES_CHECK_ID, THRESHOLD_USD, catalog, category_rule,
    category_status, check_filters, compile_plan, cost, counts, explain, is_rules_filter, load_plan,
    open_ledger, save_limit, saved_limit, saved_spend, usd_amount, validate
)  # noqa: E402
from tam_accounts import (
    DEFAULT_READER, FRESH_MAX, JOINT_MIN_N, POOL_DEFAULT, STACK_POOL, apply_estimate_filter,
    apply_joint_filters, badfits, estimate, estimate_joint, estimate_rules, examples, fill_logos, load_check,
    preview_category, sample, save_preview, stored_sample, verify
)  # noqa: E402
from tam_steps import (
    SCENARIO_CAP, anchors, apply_update, budget_doc, competitors, crosscheck, lookalikes, mark_too_small,
    misfit_scan, page, scenarios, search_coverage_cmd, site_logos, starter, starter_quote, too_small_note
)  # noqa: E402


def arg(name, default=None, cast=str):
    if name in sys.argv:
        i = sys.argv.index(name)
        if i + 1 >= len(sys.argv):
            raise PlanError("%s needs a value" % name)
        return cast(sys.argv[i + 1])
    return default


def csv_arg(name):
    v = arg(name)
    return [x.strip() for x in v.split(",") if x.strip()] if v else []


def usd_arg(name):
    v = arg(name)
    return None if v is None else usd_amount(v, name)


def run_folder(cmd):
    """The folder whose spend ledger this command shares: --run DIR, else the plan's folder, else the folder that
    holds site-logos' --out."""
    if arg("--run"):
        return arg("--run")
    path = arg("--plan") if cmd in ("anchors", "site-logos") else sys.argv[2]
    if path:
        return os.path.dirname(os.path.abspath(path))
    if cmd == "site-logos":
        return os.path.dirname(os.path.abspath(arg("--out", "site-logos")))
    raise PlanError("anchors --enrich costs money, so it needs --plan PLAN or --run DIR (the folder that holds the plan)")


def can_cost(cmd, plan):
    if cmd in ("anchors", "sample", "examples"):
        return "--enrich" in sys.argv
    if cmd == "starter":
        return "--verify" in sys.argv or bool(check_filters(plan))
    return cmd in ("site-logos", "estimate", "misfit-scan", "search-coverage", "verify", "competitors")


def money(cmd, plan=None):
    """(spent, threshold) for this command. A paid one takes the run folder's ledger, so it waits for any other paid
    command there and starts from what the run really spent, whatever --spent says."""
    spent, threshold = usd_arg("--spent"), usd_arg("--threshold")
    if can_cost(cmd, plan):
        book = open_ledger(run_folder(cmd), spent or 0.0, threshold)
        return book.spent, book.threshold
    return spent or 0.0, THRESHOLD_USD if threshold is None else threshold


def with_spend(res):
    """Adds the run's real total, so the page can show it."""
    book = tam_core.LEDGER
    return dict(res, run_spend=book.summary()) if book and isinstance(res, dict) else res


def no_plan_command(cmd):
    """`anchors` and `site-logos` take flags only (no PLAN positional)."""
    spent, threshold = money(cmd)
    if cmd == "site-logos":
        url = arg("--url")
        if not url:
            raise PlanError("usage: site-logos --url URL [--pages /customers,/case-studies] --out DIR [--slices 2]")
        return site_logos(url, csv_arg("--pages"), arg("--out", "site-logos"), arg("--slices", 2, int), spent, threshold)
    plan_path = arg("--plan")
    plan = load_plan(plan_path) if plan_path else None
    out = arg("--out")
    if out and plan is None:
        raise PlanError("--out writes the merged plan, so it needs --plan PLAN")
    res = anchors(csv_arg("--domains"), csv_arg("--names"), plan, "--enrich" in sys.argv, "--no-funding" not in sys.argv,
                  spent, threshold, "--with-neighbours" in sys.argv)
    if out and res.get("merged_plan"):
        with open(out, "w", encoding="utf-8") as f:
            json.dump(res["merged_plan"], f, indent=2, ensure_ascii=False)
            f.write("\n")
        res["written"] = os.path.abspath(out)
    return res


def main():
    cmds = ("compile", "explain", "counts", "catalog", "page", "sample", "examples", "estimate", "fill-logos", "badfits", "starter", "crosscheck",
            "lookalikes", "preview-category", "misfit-scan", "verify", "competitors", "apply-update", "anchors", "site-logos",
            "scenarios", "starter-quote", "search-coverage")
    if len(sys.argv) < 3 or sys.argv[1] not in cmds:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    cmd = sys.argv[1]
    try:
        if cmd in ("anchors", "site-logos"):
            res = with_spend(no_plan_command(cmd))
            json.dump(res, sys.stdout, indent=1, ensure_ascii=False, default=str)
            print()
            sys.exit(1 if isinstance(res, dict) and res.get("error") else 0)
        plan = load_plan(sys.argv[2])
        spent, threshold = money(cmd, plan)
        if tam_core.LEDGER:
            plan = load_plan(sys.argv[2])  # another paid command may have changed it while this one waited
        seed = arg("--seed", None) or datetime.datetime.now().strftime("%Y%m%d%H%M%S")
        if cmd == "compile":
            comp = compile_plan(plan)
            res = dict(comp, cost_usd=0)
        elif cmd == "explain":
            res = {"lines": explain(plan),
                   "proposed": [{"id": c["id"], "text": "Proposed, not applied yet: Exclude %s (%s)%s" % (
                       c.get("label", c["id"]), category_rule(c, full=True),
                       (". Unsure because: " + c["ambiguity"]) if c.get("ambiguity") else "")}
                       for c in plan.get("categories", []) if category_status(c) == "proposed"],
                   "cost_usd": 0}
        elif cmd == "counts":
            res = counts(plan)
        elif cmd == "catalog":
            res = catalog(plan)
        elif cmd == "page":
            bf, sp, th = arg("--budget-from"), usd_arg("--spent"), usd_arg("--threshold")
            budget, folder = None, run_folder(cmd)
            if bf or sp is not None or th is not None:
                limit = saved_limit(folder)
                budget = budget_doc(bf, sp, th, THRESHOLD_USD if limit is None else limit)
                budget["spent_usd"] = max(budget["spent_usd"], saved_spend(folder))
                save_limit(folder, budget["threshold_usd"])  # paid commands use it when they get no --threshold
            doc = page(plan, "--no-catalog" not in sys.argv, "--crosscheck" in sys.argv, budget)
            out = arg("--out")
            if out:
                with open(out, "w", encoding="utf-8") as f:
                    json.dump(doc, f, indent=1, ensure_ascii=False)
            res = {"tam_current": doc, "written": os.path.abspath(out) if out else None, "cost_usd": cost()}
            note = too_small_note(mark_too_small(doc), doc.get("total"))
            if note:
                res["too_small_note"] = note
                print(note, file=sys.stderr)
        elif cmd == "apply-update":
            if len(sys.argv) < 4 or sys.argv[3].startswith("--"):
                raise PlanError("usage: apply-update PLAN PAYLOAD.json [--out PLAN]")
            with open(sys.argv[2], encoding="utf-8") as f:
                raw = json.load(f)
            with open(sys.argv[3], encoding="utf-8") as f:
                payload = json.load(f)
            new, changes, warnings = apply_update(raw, payload)
            validate(new)
            out = arg("--out")
            if out:
                with open(out, "w", encoding="utf-8") as f:
                    json.dump(new, f, indent=2, ensure_ascii=False)
                    f.write("\n")
            res = {"changes": changes, "warnings": warnings, "filters": len(new["filters"]),
                   "written": os.path.abspath(out) if out else None, "cost_usd": 0}
            if not out:
                res["plan"] = new
        elif cmd == "scenarios":
            stamp = arg("--for")
            if not stamp and arg("--from"):
                with open(arg("--from"), encoding="utf-8") as f:
                    cur = json.load(f)
                stamp = (cur.get("tam_current") or cur).get("updated_at")
            if not stamp:
                raise PlanError("usage: scenarios PLAN (--for UPDATED_AT | --from tam-current.json) [--out F] [--cap 25]: "
                                "scenarios_for must be the updated_at of the tam/current doc already on the page")
            sc, meta = scenarios(plan, arg("--cap", SCENARIO_CAP, int), arg("--width", BATCH_COLUMNS, int),
                                 arg("--workers", 3, int))
            doc = {"scenarios": sc, "scenarios_for": stamp}
            out = arg("--out")
            if out:
                with open(out, "w", encoding="utf-8") as f:
                    json.dump(doc, f, indent=1, ensure_ascii=False)
            res = dict(doc, meta=meta, written=os.path.abspath(out) if out else None, cost_usd=cost())
        elif cmd == "sample":
            res = sample(plan, arg("--n", 6, int), seed, arg("--for", None), "--enrich" in sys.argv, arg("--judge", "llm"),
                         arg("--workers", 8, int), spent, threshold)
        elif cmd == "fill-logos":
            src = arg("--from")
            if not src:
                raise PlanError("usage: fill-logos PLAN --from rows.json [--out F]")
            with open(src, encoding="utf-8") as f:
                doc = json.load(f)
            res = fill_logos(doc, arg("--workers", 8, int))
            with open(arg("--out") or src, "w", encoding="utf-8") as f:
                json.dump(doc, f, indent=1, ensure_ascii=False)
            res["written"] = os.path.abspath(arg("--out") or src)
        elif cmd == "estimate":
            spec = arg("--check")
            checks = [sys.argv[i + 1] for i, a in enumerate(sys.argv[:-1]) if a == "--check"]
            # --check-id ID --label "…" (repeatable): a check whose results are imported with --from-results, no spec
            cids = [sys.argv[i + 1] for i, a in enumerate(sys.argv[:-1]) if a == "--check-id"]
            labs = [sys.argv[i + 1] for i, a in enumerate(sys.argv[:-1]) if a == "--label"]
            imported = [(c, labs[i] if i < len(labs) else None) for i, c in enumerate(cids)]
            if [c for c, _ in imported] == [RULES_CHECK_ID]:
                if checks:
                    raise PlanError("%s is imported on its own (no --check)" % RULES_CHECK_ID)
                res = estimate_rules(plan, arg("--from-results"), imported[0][1])
                if "--apply" in sys.argv:
                    with open(sys.argv[2], encoding="utf-8") as f:
                        raw = json.load(f)
                    raw["filters"] = [f for f in raw["filters"] if not is_rules_filter(f)]
                    apply_estimate_filter(raw, res["filter"])
                    validate(raw)
                    with open(sys.argv[2], "w", encoding="utf-8") as f:
                        json.dump(raw, f, indent=2, ensure_ascii=False)
                    res["applied"] = os.path.abspath(sys.argv[2])
                print(json.dumps(res, indent=1, ensure_ascii=False))
                return
            if not spec and not arg("--from-results"):
                raise PlanError("usage: estimate PLAN --check checks/SPEC.json [--check B.json ...] [--per 100] "
                                "[--seed S] [--apply] [--from-results F [--check-id ID --label \"…\" ...]] "
                                "[--min-n 10] [--spent X] [--threshold 10] [--out F]")
            # with 2+ estimated filters every check runs on one shared sample: a single new check reuses the
            # sample stored on the plan (only legacy plans without one take the chained path)
            sid = load_check(spec)["id"] if spec else None
            others = [f for f in check_filters(plan) if f.get("check_id") != sid]
            joint = len(checks) > 1 or bool(arg("--from-results")) or (bool(others) and stored_sample(plan)[0] is not None)
            if joint:
                jseed = arg("--seed", None) or (stored_sample(plan)[0] or {}).get("sample_seed") or seed
                res = estimate_joint(plan, checks, arg("--per", None, int), jseed, spent,
                                     threshold, arg("--workers", 8, int),
                                     arg("--pool", STACK_POOL, int), arg("--fresh-max", FRESH_MAX, int),
                                     arg("--from-results"), arg("--min-n", JOINT_MIN_N, int), imported)
            else:
                res = estimate(plan, spec, arg("--per", 100, int), seed, spent,
                               threshold, arg("--workers", 8, int),
                               arg("--pool", POOL_DEFAULT, int), arg("--fresh-max", FRESH_MAX, int))
            if res.get("ran") and "--apply" in sys.argv:
                with open(sys.argv[2], encoding="utf-8") as f:
                    raw = json.load(f)
                if joint:
                    apply_joint_filters(raw, res["filters"])
                else:
                    apply_estimate_filter(raw, res["filter"])
                validate(raw)
                with open(sys.argv[2], "w", encoding="utf-8") as f:
                    json.dump(raw, f, indent=2, ensure_ascii=False)
                res["applied"] = os.path.abspath(sys.argv[2])
            out = arg("--out")
            if out and res.get("ran"):
                with open(out, "w", encoding="utf-8") as f:
                    json.dump(res, f, indent=1, ensure_ascii=False)
                res = dict(res, written=os.path.abspath(out))
        elif cmd == "examples":
            res = examples(plan, arg("--per", 5, int), seed, "--keep-no-website" in sys.argv, "--enrich" in sys.argv,
                           arg("--judge", "llm"), arg("--workers", 8, int), spent,
                           threshold)
        elif cmd == "badfits":
            res = badfits(plan, arg("--per", 3, int), seed)
        elif cmd == "search-coverage":
            cid = arg("--check-id")
            if not cid:
                raise PlanError("usage: search-coverage PLAN --check-id ID [--max 40] [--probe-pages 1] [--apply]")
            res = search_coverage_cmd(plan, cid, arg("--max", 40, int), spent,
                                      threshold, arg("--probe-pages", 1, int),
                                      arg("--seed", "probe"))
            if res.get("coverage") and "--apply" in sys.argv:
                with open(sys.argv[2], encoding="utf-8") as f:
                    raw = json.load(f)
                for f in raw["filters"]:
                    if f.get("field") == "estimated" and f.get("check_id") == cid:
                        c = res["coverage"]
                        f["search_stats"] = {"coverage": c.get("share"), "match_rate": c.get("match_rate"),
                                             "join_rate": c.get("join_rate"), "known": c.get("n"),
                                             "found": c.get("found"), "total": c.get("total"),
                                             "probed": c.get("probed"), "measured_at": c.get("measured_at")}
                with open(sys.argv[2], "w", encoding="utf-8") as f:
                    json.dump(raw, f, indent=2, ensure_ascii=False)
                res["applied"] = os.path.abspath(sys.argv[2])
        elif cmd == "starter-quote":
            conf = arg("--confirmed")
            res = {"quote": starter_quote(plan, [d for d in conf.split(",") if d.strip()] if conf else None)}
            if res["quote"] is None:
                res["note"] = "No estimated filters: the starter pull is free."
        elif cmd == "starter":
            rows = arg("--rows", None, int) or (100000 if "--extract" in sys.argv else None)
            if not rows:
                raise PlanError("--rows N (or --extract) is required")
            res = starter(plan, rows, arg("--out"), spent, threshold,
                          "--verify" in sys.argv, arg("--reader", DEFAULT_READER), arg("--judge", "llm"),
                          extract="--extract" in sys.argv, seed=arg("--seed", "starter"), route=arg("--route", None))
        elif cmd == "preview-category":
            if len(sys.argv) < 4 or sys.argv[3].startswith("--"):
                raise PlanError("usage: preview-category PLAN CATEGORY_ID [--sample 12] [--save]")
            res = preview_category(plan, sys.argv[3], arg("--sample", 12, int), arg("--seed", "preview"))
            if "--save" in sys.argv:
                with open(sys.argv[2], encoding="utf-8") as f:
                    raw = json.load(f)
                save_preview(raw, sys.argv[3], res["preview"])
                with open(sys.argv[2], "w", encoding="utf-8") as f:
                    json.dump(raw, f, indent=2, ensure_ascii=False)
                    f.write("\n")
                res["saved_to"] = os.path.abspath(sys.argv[2])
        elif cmd == "misfit-scan":
            res = misfit_scan(plan, arg("--seller"), arg("--n", 200, int), arg("--seed", None) or seed,
                              arg("--judge", "llm"), spent, threshold,
                              arg("--workers", 4, int))
            out = arg("--out")
            if out and not res.get("needs_approval"):
                with open(out, "w", encoding="utf-8") as f:
                    json.dump(res, f, indent=1, ensure_ascii=False)
                res = dict(res, written=os.path.abspath(out))
        elif cmd == "verify":
            src = arg("--from")
            if not src:
                raise PlanError("usage: verify PLAN --from badfits.json|examples.json [--reader contextdev|deepseek|exa] "
                                "[--limit N] [--spent X] [--threshold 10] [--out F]")
            res = verify(plan, src, arg("--reader", DEFAULT_READER), spent,
                         threshold, arg("--limit", None, int), arg("--workers", 6, int),
                         judge=arg("--judge", "llm"))
            out = arg("--out")
            if out and res.get("ran"):
                with open(out, "w", encoding="utf-8") as f:
                    json.dump(res, f, indent=1, ensure_ascii=False)
                res = dict(res, written=os.path.abspath(out))
        elif cmd == "lookalikes":
            res = lookalikes(plan, arg("--domain"))
        elif cmd == "competitors":
            srcs = arg("--sources")
            res = competitors(plan, arg("--domain"), srcs.split(",") if srcs else None, spent,
                              threshold)
        else:
            total = None
            if "--with-total" in sys.argv:
                total = counts(plan)["total"]
            res = crosscheck(plan, total)
    except (PlanError, DeeplineError, OSError, ValueError) as e:
        json.dump(with_spend({"error": str(e), "cost_usd": cost()}), sys.stdout, indent=1)
        print()
        sys.exit(1)
    res = with_spend(res)
    json.dump(res, sys.stdout, indent=1, ensure_ascii=False, default=str)
    print()
    if isinstance(res, dict) and res.get("error"):
        sys.exit(1)


if __name__ == "__main__":
    main()
