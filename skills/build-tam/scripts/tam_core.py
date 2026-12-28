"""TAM engine, part 1 of 3: the plan, SQL, counts, estimated filters and the spend threshold (used by tam.py)."""
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time

TOOL = "free_simple_company_search"
SOURCE_LABEL = "Deepline free company database"
COLS = ("company_name, domain, normalized_domain, industry, location, linkedin_url, "
        "employee_count, year_founded")

FIELDS = ("location", "industry", "size", "founded", "name_keywords", "domains", "category", "custom", "estimated")
MODES = ("include", "exclude")
FLAG_KINDS = ("competitor", "chain", "not_buyer", "wrong_type", "wrong_size", "other")
FLAG_LABELS = {
    "competitor": "Looks like a competitor",
    "chain": "Looks like a chain or franchise location",
    "not_buyer": "Probably not a buyer",
    "wrong_type": "Looks like the wrong type of company",
    "wrong_size": "Probably the wrong size",
    "other": "Might not fit",
}
KIND_PLURAL = {
    "competitor": "competitors", "chain": "chains and franchises", "not_buyer": "companies like this",
    "wrong_type": "companies like this", "wrong_size": "companies this size", "other": "companies like this",
}

# employee_count holds the TOP of a LinkedIn-style band. Verified with
# GROUP BY employee_count: only these 8 values exist (no NULLs).
BANDS = [  # (band id, min, max, employee_count value, label)
    ("1-10", 1, 10, 10, "1–10"),
    ("11-50", 11, 50, 50, "11–50"),
    ("51-200", 51, 200, 200, "51–200"),
    ("201-500", 201, 500, 500, "201–500"),
    ("501-1000", 501, 1000, 1000, "501–1,000"),
    ("1001-5000", 1001, 5000, 5000, "1,001–5,000"),
    ("5001-10000", 5001, 10000, 10000, "5,001–10,000"),
    ("10001+", 10001, None, 10001, "10,001+"),
]
BAND_BY_ID = {b[0]: b for b in BANDS}
BAND_BY_EC = {b[3]: b for b in BANDS}

COUNTRY_ISO = {
    "united states": "US", "canada": "CA", "united kingdom": "GB", "australia": "AU", "germany": "DE",
    "france": "FR", "ireland": "IE", "netherlands": "NL", "spain": "ES", "italy": "IT", "india": "IN",
    "new zealand": "NZ", "mexico": "MX", "brazil": "BR", "sweden": "SE", "switzerland": "CH",
}

# Generic bad-fit hunts, run inside the FINAL TAM (what the exclusions don't catch).
# A plan can switch one off with "hunts": {"staffing": false} or add its own.
DEFAULT_HUNTS = [
    {"id": "staffing", "kind": "not_buyer", "label": "Staffing or recruiting agency",
     "plural": "staffing and recruiting agencies",
     "keywords": ["staffing", "temp agency", "temporary employment", "recruiting", "recruitment",
                  "personnel services", "employment agency", "workforce solutions"],
     "industries": ["staffing and recruiting", "staffing & recruiting"],
     "reason": "A staffing or recruiting agency. Much of its listed headcount may be people it places "
               "at other companies, so it may not buy like an employer of that size."},
    {"id": "brokers", "kind": "not_buyer", "label": "Broker or middleman", "plural": "brokers",
     "keywords": ["broker", "brokers", "brokerage"],
     "reason": "A broker or middleman. It sells other companies' products, so it may be a channel "
               "rather than a buyer."},
    {"id": "freelance", "kind": "not_buyer", "label": "Freelancer network", "plural": "freelancer networks",
     "keywords": ["freelance", "freelancer", "independent contractor", "virtual assistant"],
     "reason": "Looks like a freelancer network: the headcount is likely independent contractors, "
               "not a team in one office."},
    {"id": "student_club", "kind": "other", "label": "Student club", "flag_label": "Student club",
     "plural": "student clubs and chapters",
     "keywords": ["student club", "student chapter", "student association", "student society", "student organization",
                  "developer student club", "developer student clubs", "gdsc", "university club", "campus chapter",
                  "alumni association"],
     "reason": "A student club, chapter or university group, not a company: it rarely buys like one."},
    {"id": "misfiled", "kind": "wrong_type", "label": "Name contradicts its industry",
     "plural": "companies whose name contradicts their industry",
     # software filed under a business's name is usually vertical software (a dental-practice app is 'Oryx
     # Dental', filed under computer software): a name word alone isn't evidence against a software label
     "software_ok": True,
     "pairs": [
         (["restaurant", "pizza", "taqueria", "sushi", "bistro", "bar & grill"],
          ["restaurants", "food & beverages", "hospitality", "food production", "events services",
           "leisure, travel & tourism", "entertainment", "wine and spirits"]),
         (["cruise"], ["leisure, travel & tourism", "maritime", "hospitality", "entertainment",
                       "transportation/trucking/railroad"]),
         (["church", "ministries", "parish"], ["religious institutions", "non-profit organization management",
                                               "civic & social organization", "philanthropy",
                                               "individual & family services"]),
         (["dental", "dentistry", "orthodont"], ["medical practice", "hospital & health care",
                                                 "health, wellness and fitness", "medical devices"]),
         (["law firm", "attorneys", "law office"], ["law practice", "legal services"]),
         (["roofing", "plumbing", "excavating"], ["construction", "building materials", "facilities services",
                                                  "civil engineering", "consumer services",
                                                  "environmental services", "mechanical or industrial engineering"]),
     ],
     "reason": "The name says one kind of business but the industry label says another, so it may be "
               "misfiled and not the type of company the filters meant."},
]
# Rows whose only web address is a profile on one of these hosts don't have a site of their own.
PLATFORM_DOMAINS = ["yelp.com", "facebook.com", "linkedin.com", "linktr.ee", "instagram.com", "sites.google.com",
                    "google.com", "twitter.com", "x.com", "youtube.com", "tiktok.com", "fiverr.com", "upwork.com",
                    "meetup.com", "business.site", "wixsite.com", "weebly.com", "wordpress.com", "blogspot.com",
                    "squarespace.com", "godaddysites.com", "carrd.co", "beacons.ai", "bit.ly", "github.io",
                    "angel.co", "wellfound.com", "crunchbase.com", "eventbrite.com", "patreon.com", "archive.org",
                    "wikipedia.org", "calendly.com", "github.com", "bbb.org", "manta.com", "behance.net",
                    "dribbble.com", "medium.com", "substack.com", "notion.site", "yellowpages.com", "mapquest.com",
                    "zillow.com", "realtor.com", "about.me", "tumblr.com", "vimeo.com", "pinterest.com", "t.me",
                    "thebluebook.com", "buildzoom.com", "houzz.com", "angi.com", "homeadvisor.com", "nextdoor.com"]
FUNCTION_WORDS = {"of", "for", "and", "the", "in", "at", "de", "on", "to", "by", "a", "an", "y", "e", "et", "du", "des"}
GENERIC_WORDS = {
    "first", "national", "state", "real", "estate", "main", "street", "american", "united", "community", "citizens",
    "home", "homes", "group", "bank", "insurance", "financial", "services", "service", "solutions", "law", "legal",
    "office", "offices", "consulting", "marketing", "digital", "media", "design", "creative", "tech", "technology",
    "technologies", "software", "systems", "capital", "partners", "associates", "management", "advisors", "wealth",
    "realty", "properties", "property", "mortgage", "title", "agency", "global", "international", "north", "south",
    "east", "west", "central", "pacific", "atlantic", "new", "city", "county", "family", "health", "medical", "care",
    "dental", "center", "centre", "data", "web", "it", "pro", "smart", "green", "blue", "red", "big", "little", "old",
    "great", "premier", "elite", "advanced", "integrated", "professional", "general", "construction", "builders",
    "engineering", "accounting", "tax", "cpa", "cpas", "llc", "inc", "co", "company", "york", "texas", "california",
    "florida", "san", "los", "st", "saint", "law", "firm", "clinic", "practice", "associates", "england", "coast",
    "lakes", "diego", "primary", "francisco", "angeles", "choice", "federal", "valley", "mountain", "river", "bay", "lake",
    "park", "point", "summit", "peak", "star", "sun", "us", "tri", "area", "gulf", "rocky", "mental",
    "peoples", "people", "five", "southern", "northern", "eastern", "western", "midwest", "metro", "regional", "usa", "america", "world", "best", "top"}
CHAIN_MIN = 5  # a name stem across this many domains or locations counts as a chain candidate
STOP_LEAD = "the|a|an|la|el|le|les|los|las|de|di|da"


DATA_NOTE = ("Counts are distinct companies (one per website, or per LinkedIn page when there is no website), "
             "not table rows. Data snapshot: every row has updated_at 2026-10-27. Fill rates: industry is blank for "
             "about 20% of US companies, year_founded is filled for about 37% overall (66-70% at 51+ employees), "
             "domain for 66%, linkedin_url for 100%.")


class PlanError(ValueError):
    pass


class DeeplineError(RuntimeError):
    pass


# ---------------------------------------------------------------- quoting

def lit(value):
    """A Snowflake string literal. Backslash escapes in Snowflake literals, so double it."""
    if value is None:
        raise PlanError("empty value")
    s = str(value)
    if "\x00" in s:
        raise PlanError("NUL byte in value")
    return "'" + s.replace("\\", "\\\\").replace("'", "''") + "'"


def like_pattern(text, prefix="%", suffix="%"):
    """ILIKE pattern that matches `text` literally (uses ESCAPE '!')."""
    s = str(text)
    s = s.replace("!", "!!").replace("%", "!%").replace("_", "!_")
    return lit(prefix + s + suffix) + " ESCAPE '!'"


def check_fragment(sql, where="fragment"):
    """Reject SQL fragments that could break out of a WHERE clause."""
    if not isinstance(sql, str) or not sql.strip():
        raise PlanError("%s: SQL fragment is empty" % where)
    # Walk the text, tracking string literals, so we can check what's outside them.
    depth, i, n, outside = 0, 0, len(sql), []
    while i < n:
        c = sql[i]
        if c == "'":
            i += 1
            while i < n:
                if sql[i] == "\\":
                    i += 2
                    continue
                if sql[i] == "'":
                    if i + 1 < n and sql[i + 1] == "'":
                        i += 2
                        continue
                    break
                i += 1
            if i >= n:
                raise PlanError("%s: unterminated string literal" % where)
            i += 1
            outside.append(" ")
            continue
        if c == "(":
            depth += 1
        elif c == ")":
            depth -= 1
            if depth < 0:
                raise PlanError("%s: unbalanced ')'" % where)
        outside.append(c)
        i += 1
    if depth != 0:
        raise PlanError("%s: unbalanced '('" % where)
    out = "".join(outside)
    if ";" in sql:
        raise PlanError("%s: ';' is not allowed" % where)
    if "--" in sql or "/*" in sql or "*/" in sql or "//" in out:
        raise PlanError("%s: SQL comments are not allowed" % where)
    if re.search(r"\b(select|union|insert|update|delete|drop|alter|create|grant|call|exec|merge|copy|put|get)\b",
                 out, re.I):
        raise PlanError("%s: only WHERE conditions are allowed (no SELECT/UNION/DDL)" % where)
    return "(" + sql.strip() + ")"


# ---------------------------------------------------------------- field compilers

def normalize_domain(d):
    d = str(d).strip().lower()
    d = re.sub(r"^[a-z]+://", "", d)
    d = d.split("/")[0].split("?")[0]
    if d.startswith("www."):
        d = d[4:]
    if not re.match(r"^[a-z0-9.-]+\.[a-z]{2,}$", d):
        raise PlanError("not a domain: %r" % d)
    return d


COUNTRY_SQL = "TRIM(SPLIT_PART(location, ',', -1))"
STATE_SQL = "TRIM(SPLIT_PART(location, ',', -2))"


def location_cond(values):
    """'united states' matches the country part; 'texas, united states' matches state + country.

    location is lower case "city, state, country" (or fewer parts, e.g. just "united states"),
    so the country is the last comma part and the state the second-to-last.
    """
    countries, states = [], []
    for v in values:
        parts = [p.strip() for p in str(v).strip().lower().split(",") if p.strip()]
        if len(parts) == 1:
            countries.append(parts[0])
        elif len(parts) == 2:
            states.append((parts[0], parts[1]))
        elif parts:
            raise PlanError("location %r: use 'country' or 'state, country'" % v)
    out = []
    if countries:
        out.append("%s IN (%s)" % (COUNTRY_SQL, ", ".join(lit(c) for c in dict.fromkeys(countries))))
    for st, c in dict.fromkeys(states):
        out.append("(%s = %s AND %s = %s)" % (STATE_SQL, lit(st), COUNTRY_SQL, lit(c)))
    if not out:
        raise PlanError("location filter has no values")
    return "(" + " OR ".join(out) + ")"


def industry_cond(values):
    vals = [str(v).strip().lower() for v in values if str(v).strip()]
    if not vals:
        raise PlanError("industry filter has no values")
    return "(industry IN (%s))" % ", ".join(lit(v) for v in vals)


def re_escape(text):
    """Escape regex specials only; '-', '&', '/', and quotes stay as they are (same in Python and Snowflake)."""
    return re.sub(r"([.^$*+?()\[\]{}|\\])", r"\\\1", text)


def kw_regex(kw):
    """Whole-word regex for a keyword. A trailing '*' makes it a prefix ('distribut*' matches 'distributor')."""
    k = str(kw).strip().lower()
    prefix = k.endswith("*")
    k = k.rstrip("*").strip()
    if not k:
        raise PlanError("empty keyword")
    body = r"\s+".join(re_escape(w) for w in k.split())
    return "(^|[^a-z0-9])" + body + ("" if prefix else "([^a-z0-9]|$)")


def kw_match(kw, text):
    return bool(re.search(kw_regex(kw), (text or "").lower()))


def kw_cond(kw, column="company_name"):
    return "REGEXP_INSTR(%s, %s, 1, 1, 0, 'i') > 0" % (column, lit(kw_regex(kw)))


def keywords_cond(values, column="company_name"):
    vals = [str(v).strip() for v in values if str(v).strip()]
    if not vals:
        raise PlanError("keyword filter has no values")
    return "(" + " OR ".join(kw_cond(v, column) for v in vals) + ")"


def parse_size_value(v):
    """'51-200' | '51–200' | '500+' | band id -> (min, max or None)."""
    s = str(v).strip().replace("–", "-").replace("—", "-").replace(",", "").replace(" ", "")
    if s in BAND_BY_ID:
        b = BAND_BY_ID[s]
        return b[1], b[2]
    m = re.match(r"^(\d+)\+$", s)
    if m:
        return int(m.group(1)), None
    m = re.match(r"^(\d+)-(\d+)$", s)
    if m and int(m.group(1)) <= int(m.group(2)):
        return int(m.group(1)), int(m.group(2))
    raise PlanError("size value %r is not a band like '11-50' or a range like '51-100' or '500+'" % v)


def size_mapping(values):
    """Map requested size values onto the bands the table stores.

    Returns dict(employee_counts, bands, status, note). A range that doesn't
    line up with band edges is widened to the covering bands and marked
    approximate, with a note saying what was counted instead.
    """
    chosen, notes = [], []
    for v in values:
        lo, hi = parse_size_value(v)
        cover = [b for b in BANDS if b[1] <= (hi if hi is not None else float("inf"))
                 and (b[2] is None or b[2] >= lo)]
        if not cover:
            raise PlanError("size value %r matches no band" % v)
        exact = cover[0][1] == lo and cover[-1][2] == hi
        if not exact:
            req = "%s–%s" % (format(lo, ","), format(hi, ",")) if hi is not None else "%s+" % format(lo, ",")
            got = band_span_label([b[0] for b in cover])
            notes.append("%s isn't measurable: the free data stores headcount bands, so this counts %s "
                         "employees." % (req, got))
        for b in cover:
            if b[0] not in chosen:
                chosen.append(b[0])
    chosen.sort(key=lambda bid: BAND_BY_ID[bid][1])
    if "1-10" in chosen:
        notes.append("The 1–10 band also holds companies whose size is unknown (79% of all rows sit in it), "
                     "so it overstates real 1–10 companies.")
    return {"bands": chosen, "employee_counts": [BAND_BY_ID[b][3] for b in chosen],
            "status": "approximate" if any("isn't measurable" in n or "unknown" in n for n in notes) else "measured",
            "note": " ".join(notes) or None}


def band_span_label(band_ids):
    """['11-50','51-200'] -> '11–200'; non-contiguous bands are listed."""
    bands = sorted((BAND_BY_ID[b] for b in band_ids), key=lambda b: b[1])
    runs, cur = [], [bands[0]]
    for b in bands[1:]:
        if cur[-1][2] is not None and b[1] == cur[-1][2] + 1:
            cur.append(b)
        else:
            runs.append(cur)
            cur = [b]
    runs.append(cur)
    out = []
    for r in runs:
        lo, hi = r[0][1], r[-1][2]
        out.append("%s+" % format(lo, ",") if hi is None else "%s–%s" % (format(lo, ","), format(hi, ",")))
    return ", ".join(out)


def size_cond(values):
    m = size_mapping(values)
    return "(employee_count IN (%s))" % ", ".join(str(x) for x in m["employee_counts"]), m


def founded_cond(values):
    if not isinstance(values, (list, tuple)) or len(values) != 2:
        raise PlanError("founded values must be [min, max] (null = open)")
    lo, hi = values
    parts = []
    for v, op in ((lo, ">="), (hi, "<=")):
        if v is None:
            continue
        # Reject anything that isn't a whole number (2024.5, "2024", true). A JSON 2024.0 is the whole number 2024:
        # JavaScript's JSON.parse can't tell it from 2024, so the plays' engine (tam-core.ts) sees the same value.
        if isinstance(v, bool) or not isinstance(v, (int, float)) or (isinstance(v, float) and not v.is_integer()) \
                or not 1600 <= v <= 2100:
            raise PlanError("founded year must be an integer year or null: %r" % (v,))
        parts.append("year_founded %s %d" % (op, int(v)))
    if not parts:
        raise PlanError("founded filter needs a min or a max year")
    return "(" + " AND ".join(parts) + ")"


def category_cond(cat):
    """Category match, minus its keep_domains: (core AND normalized_domain NOT IN keep)."""
    core = category_core(cat)
    keep = cat.get("keep_domains") or []
    if not keep:
        return core
    return "(%s AND COALESCE(normalized_domain NOT IN (%s), TRUE))" % (
        core, ", ".join(lit(normalize_domain(d)) for d in keep))


def category_core(cat):
    parts = []
    if cat.get("keywords"):
        parts.append(keywords_cond(cat["keywords"]))
    if cat.get("industries"):
        parts.append(industry_cond(cat["industries"]))
    if cat.get("domains"):
        parts.append("(normalized_domain IN (%s))" % ", ".join(lit(normalize_domain(d)) for d in cat["domains"]))
    if cat.get("sql"):
        parts.append(check_fragment(cat["sql"], "category %s" % cat.get("id")))
    if not parts:
        raise PlanError("category %r needs sql, keywords, industries or domains" % cat.get("id"))
    return "(" + " OR ".join(parts) + ")"


# ---------------------------------------------------------------- plan

def load_plan(path):
    with open(path, encoding="utf-8") as f:
        plan = json.load(f)
    validate(plan)
    return plan


def is_proposed_filter(f):
    """A funnel row shown on the page as 'Proposed, not applied yet': never part of the funnel or total."""
    return f.get("status") == "proposed"


def active_filters(plan):
    return [f for f in plan.get("filters") or [] if not is_proposed_filter(f)]


def validate(plan):
    if not isinstance(plan.get("filters"), list):
        raise PlanError("plan needs a 'filters' list")
    # Estimated (sampled) filters always come after every exact filter, so the exact counts read first
    # and the estimate scales the final result, whatever order they were added in. Proposed rows keep their place.
    fs = list(plan["filters"])
    slots = [i for i, f in enumerate(fs) if f.get("status") != "proposed"]
    applied = [fs[i] for i in slots]
    applied = [f for f in applied if f.get("field") != "estimated"] + [f for f in applied if f.get("field") == "estimated"]
    for i, f in zip(slots, applied):
        fs[i] = f
    plan["filters"] = fs
    cats = {c.get("id"): c for c in plan.get("categories", [])}
    seen = set()
    for c in plan.get("categories", []):
        if not c.get("id"):
            raise PlanError("every category needs an id")
        if c.get("kind", "other") not in FLAG_KINDS:
            raise PlanError("category %s: kind must be one of %s" % (c["id"], ", ".join(FLAG_KINDS)))
        if category_status(c) not in ("proposed", "confirmed", "rejected"):
            raise PlanError("category %s: status must be 'proposed', 'confirmed' or 'rejected' (count accuracy goes in "
                            "'accuracy')" % c["id"])
        category_cond(c)
    for f in plan["filters"]:
        fid = f.get("id")
        if not fid or fid in seen:
            raise PlanError("every filter needs a unique id (bad: %r)" % fid)
        seen.add(fid)
        if f.get("field") not in FIELDS:
            raise PlanError("filter %s: field must be one of %s" % (fid, ", ".join(FIELDS)))
        if f.get("mode") not in MODES:
            raise PlanError("filter %s: mode must be 'include' or 'exclude'" % fid)
        if is_proposed_filter(f):
            if f["field"] != "category" or f["mode"] != "exclude" or len(f.get("values") or []) != 1:
                raise PlanError("filter %s: a 'proposed' row must be field 'category', mode 'exclude' and exactly one "
                                "category id in values" % fid)
            v = f["values"][0]
            if v not in cats:
                raise PlanError("filter %s: unknown category %r" % (fid, v))
            if category_status(cats[v]) == "rejected":
                raise PlanError("filter %s: category %r was rejected; drop the proposed row" % (fid, v))
        elif f["field"] == "category":
            for v in f.get("values", []):
                if v not in cats:
                    raise PlanError("filter %s: unknown category %r" % (fid, v))
                if category_status(cats[v]) != "confirmed":
                    raise PlanError("filter %s uses category %r, which isn't 'confirmed'. Show the user "
                                    "`preview-category` and set status 'confirmed' only after they say yes "
                                    "(until then the row can stay with status 'proposed', which isn't applied)."
                                    % (fid, v))
        if f["field"] == "custom" and not f.get("sql"):
            raise PlanError("filter %s: custom filters need a 'sql' fragment" % fid)
        if f["field"] == "estimated":
            if f["mode"] not in ("include", "exclude") or not isinstance(f.get("by_segment"), dict) or \
                    not f["by_segment"] or (f["mode"] == "exclude" and f.get("check_id") != RULES_CHECK_ID):
                raise PlanError("filter %s: an 'estimated' filter is mode 'include' (mode 'exclude' only for the "
                                "spot-check rules, %s) with by_segment {segment: {share, n, hits}} (write it with "
                                "`estimate --apply`)" % (fid, RULES_CHECK_ID))
            for seg, b in f["by_segment"].items():
                if not isinstance(b, dict) or not 0 <= float(b.get("share", -1)) <= 1 or \
                        (int(b.get("n", 0)) < 1 and int(b.get("joint_n", 0)) < 1):
                    raise PlanError("filter %s: by_segment[%r] needs share 0..1 and n >= 1" % (fid, seg))
        filter_cond(f, cats)
    for s in plan.get("segments", []):
        segment_cond(s)
    return True


def filter_cond(f, cats):
    """Positive condition for a filter (what its values match), plus meta."""
    field, vals = f["field"], f.get("values") or []
    meta = {"status": "measured", "note": None}
    if field == "location":
        c = location_cond(vals)
    elif field == "industry":
        c = industry_cond(vals)
    elif field == "size":
        c, m = size_cond(vals)
        meta.update(status=m["status"], note=m["note"], bands=m["bands"])
    elif field == "founded":
        c = founded_cond(vals)
        if f["mode"] == "include":
            meta["note"] = ("Companies with no founding year on file are left out (the year is filled for about "
                            "37% of companies, 66-70% at 51+ employees).")
    elif field == "name_keywords":
        c = keywords_cond(vals)
        meta.update(status="approximate", note="Matched on company name, so it misses companies whose "
                                               "name doesn't say it and can catch a few that do by accident.")
    elif field == "domains":
        if not vals:
            raise PlanError("filter %s has no domains" % f["id"])
        c = "(normalized_domain IN (%s))" % ", ".join(lit(normalize_domain(d)) for d in vals)
    elif field == "category":
        if not vals:
            raise PlanError("filter %s has no categories" % f["id"])
        c = "(" + " OR ".join(category_cond(cats[v]) for v in vals) + ")"
        if any(cats[v].get("accuracy", "approximate") != "measured" for v in vals):
            meta.update(status="approximate",
                        note="Categories are matched by rules (mostly name keywords), so the count is a "
                             "close estimate of the real number.")
    elif field == "estimated":
        # not a condition on the table: counts multiply each segment by its sampled share (apply_estimates)
        c = "TRUE"
        meta.update(status="approximate", note=None)
    else:  # custom
        c = check_fragment(f["sql"], "filter %s" % f["id"])
        meta.update(status=f.get("status") or "approximate", note=f.get("note"))
    if f.get("note") and field != "custom":
        meta["note"] = f["note"] if not meta["note"] else meta["note"]
    return c, meta


def step_cond(f, cats):
    c, _ = filter_cond(f, cats)
    if f["mode"] == "include" or f["field"] == "estimated":
        return c  # an estimated filter never narrows the SQL, in either mode: apply_estimates scales the counts
    # COALESCE so a NULL column (e.g. no industry) is kept by an exclusion, not dropped.
    return "(NOT COALESCE(%s, FALSE))" % c


def is_category_exclusion(f):
    """Exclusions that remove 'kinds of company' (bad fits), not market shape."""
    return f["mode"] == "exclude" and f["field"] in ("category", "name_keywords", "domains", "custom")


def where_all(conds):
    return " AND ".join(conds) if conds else "TRUE"


def compile_plan(plan):
    cats = {c["id"]: c for c in plan.get("categories", [])}
    steps, acc = [], []
    for f in active_filters(plan):
        acc.append(step_cond(f, cats))
        steps.append({"id": f["id"], "field": f["field"], "mode": f["mode"], "where": where_all(acc)})
    broad = [step_cond(f, cats) for f in active_filters(plan) if not is_category_exclusion(f)]
    return {"steps": steps, "tam": where_all(acc), "broad": where_all(broad),
            "broad_skips": [f["id"] for f in active_filters(plan) if is_category_exclusion(f)]}


def segment_cond(s):
    by = s.get("by") or s.get("field") or ("sql" if s.get("sql") else None)
    vals = s.get("values") or []
    if by == "industry":
        return industry_cond(vals), "measured", "industry is " + human_list(vals)
    if by == "location":
        return location_cond(vals), "measured", "located in " + human_list(vals)
    if by == "size":
        c, m = size_cond(vals)
        return c, m["status"], band_span_label(m["bands"]) + " employees"
    if by in ("name_keywords", "keywords"):
        return keywords_cond(vals), "approximate", "name contains " + human_list(vals, quote=True)
    if by == "sql":
        return check_fragment(s.get("sql"), "segment %s" % s.get("name")), "approximate", s.get("rule") or "custom rule"
    raise PlanError("segment %r needs by: industry|location|size|name_keywords or a sql fragment" % s.get("name"))


def segments_of(plan):
    out = []
    for s in plan.get("segments", []):
        c, status, rule = segment_cond(s)
        out.append({"name": s["name"], "cond": c, "status": status, "rule": s.get("rule") or rule,
                    "by": s.get("by") or ("sql" if s.get("sql") else s.get("field"))})
    return out


def other_name(plan):
    return plan.get("other_segment_name") or "Other"


def other_cond(segs):
    if not segs:
        return "TRUE"
    return "(NOT COALESCE(%s, FALSE))" % ("(" + " OR ".join(s["cond"] for s in segs) + ")")


# ---------------------------------------------------------------- plain English

def title(s):
    if s is None:
        return None
    s = str(s)
    small = {"and", "or", "of", "the", "&", "for", "in", "a", "an", "to"}
    words = re.split(r"(\s+)", s)
    out = []
    for i, w in enumerate(words):
        if w.strip() and (i == 0 or w.lower() not in small):
            w = "-".join(p[:1].upper() + p[1:] for p in w.split("-"))
        out.append(w)
    return "".join(out)


def human_list(vals, quote=False, limit=6, keep_case=False):
    """keep_case: the values are labels the user wrote (category labels): keep them exactly as written."""
    vals = [("'%s'" % v) if quote else (str(v) if keep_case else title(v)) for v in vals]
    if len(vals) > limit:
        vals = vals[:limit] + ["%d more" % (len(vals) - limit)]
    if len(vals) <= 1:
        return "".join(vals)
    return ", ".join(vals[:-1]) + " or " + vals[-1] if quote else ", ".join(vals)


def auto_label(f, cats):
    field, vals = f["field"], f.get("values") or []
    if field == "location":
        return human_list(vals)
    if field == "industry":
        return human_list(vals)
    if field == "size":
        return band_span_label(size_mapping(vals)["bands"]) + " employees"
    if field == "founded":
        lo, hi = vals
        if lo and hi:
            return "Founded %d–%d" % (lo, hi)
        return "Founded %s %d" % ("in or after" if lo else "in or before", lo or hi)
    if field == "name_keywords":
        return "Names containing " + human_list(vals, quote=True)
    if field == "domains":
        return "%d specific compan%s" % (len(vals), "y" if len(vals) == 1 else "ies")
    if field == "category":
        return human_list([cats[v].get("label", v) for v in vals], keep_case=True)
    if field == "estimated":
        return "Passes the check %s (estimated from a sample)" % (f.get("check_id") or f.get("check") or "")
    return f.get("note") or "Custom rule"


LABEL_MODE_WORD = re.compile(r"^\s*(include only|include|exclude)\b\s*:?\s*", re.I)


def strip_mode_word(label):
    """'Exclude: Competitors' -> 'Competitors', so explain doesn't print 'Exclude: Exclude: …'."""
    out = LABEL_MODE_WORD.sub("", str(label), count=1)
    return out[:1].upper() + out[1:] if out.strip() else str(label)


def explain(plan):
    cats = {c["id"]: c for c in plan.get("categories", [])}
    lines = []
    for f in plan["filters"]:
        word = "Include only" if f["mode"] == "include" else "Exclude"
        label = strip_mode_word(f.get("label") or auto_label(f, cats))
        _, meta = filter_cond(f, cats)
        detail = None
        if f["field"] == "category":
            detail = "; ".join(category_rule(cats[v]) if len(f["values"]) == 1 else
                               "%s: %s" % (cats[v].get("label", v), category_rule(cats[v])) for v in f["values"])
        elif f["field"] == "estimated" and is_rules_filter(f):
            bs = list((f.get("by_segment") or {}).values())
            detail = "estimated from your spot check: your rules left out %d of %d rated accounts" % (
                sum(int(b.get("hits", 0)) for b in bs), sum(int(b.get("n", 0)) for b in bs))
        elif f["field"] == "estimated":
            bs = list((f.get("by_segment") or {}).values())
            given = [g.get("label") or g["id"] for g in plan["filters"] if g.get("id") in (f.get("conditional_on") or [])]
            detail = "estimated from a sample: %d of %d%s passed" % (
                sum(int(b.get("hits", 0)) for b in bs), sum(int(b.get("n", 0)) for b in bs),
                (" sampled companies that are %s also" % " and ".join(plain_est_label(g) for g in given)) if given
                else " sampled companies")
        elif f["field"] == "custom":
            detail = f.get("note")
        text = "%s: %s" % (word, label)
        if detail:
            text += " (%s)" % detail
        if f["field"] in ("category", "name_keywords") and meta["status"] != "measured":
            text += ". Approximate: matched by rules on name, industry or website"
        elif meta.get("note") and f["field"] != "custom":
            text += ". " + meta["note"]
        if f.get("inferred"):
            text += " [Claude's guess%s]" % ((": " + f["evidence"]) if f.get("evidence") else "")
        if is_proposed_filter(f):
            lines.append({"id": f["id"], "mode": f["mode"], "text": "Proposed, not applied yet: " + text,
                          "proposed": True})
            continue
        lines.append({"id": f["id"], "mode": f["mode"], "text": text})
    return lines


def category_rule(cat, full=False):
    if cat.get("rule") and not full:
        return cat["rule"]
    bits = []
    if cat.get("keywords"):
        kws = [k.rstrip("*") + ("…" if k.endswith("*") else "") for k in cat["keywords"]]
        bits.append("name contains the whole word " + human_list(kws, quote=True, limit=99 if full else 6))
    if cat.get("industries"):
        bits.append("industry is " + human_list(cat["industries"]))
    if cat.get("domains"):
        bits.append("%d listed domains" % len(cat["domains"]))
    if cat.get("sql"):
        bits.append(cat.get("rule") or "a custom rule") if (full or not bits) else None
    text = " OR ".join(b for b in bits if b)
    if cat.get("keep_domains"):
        text += "; never %s" % ", ".join(normalize_domain(d) for d in cat["keep_domains"])
    return text


# ---------------------------------------------------------------- spend ledger (one per run folder)

SPEND_DIR = ".tam-spend"


def usd_amount(v, name="amount"):
    """A dollar amount from the command line or a file. NaN, infinite and negative amounts would defeat the limit."""
    if isinstance(v, bool):
        raise PlanError("%s must be a dollar amount of 0 or more" % name)
    try:
        n = float(v)
    except (TypeError, ValueError):
        n = -1.0
    if not (math.isfinite(n) and n >= 0):
        raise PlanError("%s must be a dollar amount of 0 or more" % name)
    return n


def read_spend_file(folder, name):
    path = os.path.join(folder, SPEND_DIR, name)
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
        if not isinstance(d, dict):
            raise ValueError("not an object")
        return d
    except FileNotFoundError:
        return {}
    except ValueError:  # never guess that nothing was spent
        raise PlanError("%s is unreadable, so the money already spent is unknown. Check it before any paid step." % path)


def write_spend_file(folder, name, doc):
    d = os.path.join(folder, SPEND_DIR)
    os.makedirs(d, exist_ok=True)
    tmp = os.path.join(d, "%s.%d.tmp" % (name, os.getpid()))
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(doc, f)
    os.replace(tmp, os.path.join(d, name))


def saved_limit(folder):
    v = read_spend_file(folder, "limit.json").get("threshold_usd")
    return None if v is None else usd_amount(v, "the saved limit")


def save_limit(folder, threshold):
    write_spend_file(folder, "limit.json", {"threshold_usd": usd_amount(threshold, "--threshold")})


def saved_spend(folder):
    return usd_amount(read_spend_file(folder, "ledger.json").get("spent_usd", 0), "the saved spend")


def lock_file(f, wait):
    """An exclusive lock the system drops when the process ends. False when another process holds it (wait=False)."""
    try:
        import fcntl
    except ImportError:
        import msvcrt
        import time
        while True:
            try:
                f.seek(0)
                msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
                return True
            except OSError:
                if not wait:
                    return False
                time.sleep(0.5)
    try:
        fcntl.flock(f, fcntl.LOCK_EX | (0 if wait else fcntl.LOCK_NB))
        return True
    except BlockingIOError:
        return False


class SpendLedger:
    """What a run folder has spent, shared by every paid command in it. Only one paid command runs at a time: the next
    one waits, then starts from the real total. Each call's worst case is saved before the call and replaced by the
    charge after it, so a killed command leaves the worst case counted, never less."""

    def __init__(self, folder, spent=0.0, threshold=None):
        import threading
        self.folder, self.cond, self.held = os.path.abspath(folder), threading.Condition(), 0.0
        os.makedirs(os.path.join(self.folder, SPEND_DIR), exist_ok=True)
        self.lock = open(os.path.join(self.folder, SPEND_DIR, "run.lock"), "a+")
        if not lock_file(self.lock, wait=False):
            print("Waiting for another paid step in this run to finish.", file=sys.stderr)
            lock_file(self.lock, wait=True)
        try:
            self.load(spent, threshold)
        except BaseException:
            self.close()
            raise

    def load(self, spent, threshold):
        d = read_spend_file(self.folder, "ledger.json")
        known = saved_spend(self.folder) + usd_amount(d.get("pending_usd", 0), "the saved pending spend")
        # --spent can only raise the total (it also covers plays, which run outside this ledger)
        self.spent = max(known, usd_amount(spent, "--spent"))
        if threshold is not None:
            save_limit(self.folder, threshold)
        limit = saved_limit(self.folder)
        self.threshold = THRESHOLD_USD if limit is None else limit
        self.save()

    def save(self):
        write_spend_file(self.folder, "ledger.json", {"spent_usd": round(self.spent, 6), "pending_usd": round(self.held, 6)})

    def hold(self, usd):
        """Reserve a call's worst case. Waits for calls in flight to settle; False when it can't fit."""
        with self.cond:
            while fits(self.spent, usd, self.threshold):
                if self.held <= 1e-9 or fits(self.spent + self.held, usd, self.threshold):
                    self.held += usd
                    self.save()
                    return True
                self.cond.wait()
            return False

    def settle(self, held, usd):
        with self.cond:
            self.held = max(0.0, self.held - held)
            self.spent += usd
            if held or usd:
                self.save()
            self.cond.notify_all()

    def summary(self):
        return {"spent_usd": round(self.spent, 6), "threshold_usd": self.threshold}

    def close(self):
        self.lock.close()


LEDGER = None  # set by tam.py for paid commands


def open_ledger(folder, spent=0.0, threshold=None):
    global LEDGER
    LEDGER = SpendLedger(folder, spent, threshold)
    return LEDGER


# ---------------------------------------------------------------- Deepline

COST = []


def deepline_exe():
    exe = os.environ.get("DEEPLINE_BIN") or shutil.which("deepline")
    if not exe:
        raise DeeplineError("deepline CLI not found. Put its folder on PATH (or set DEEPLINE_BIN); "
                            "install it from https://code.deepline.com/INSTALL.md")
    return exe


def run_tool(tool, payload, allow_usd=0.0, fresh=False):
    """fresh=True adds `--fresh` ("Call providers again instead of reusing saved results"): Deepline saves results,
    including a free-search timeout, and replays them in under a second, so every retry must be fresh."""
    exe, book, allow = deepline_exe(), LEDGER, float(allow_usd)
    if book and allow > 0 and not book.hold(allow):
        raise DeeplineError("stopped: the run would pass the $%.2f threshold" % book.threshold)
    usd = allow  # until the charge is known, count the most this call was allowed
    try:
        try:
            r = subprocess.run([exe, "run", tool, "--input", json.dumps(payload), "--json"]
                               + (["--fresh"] if fresh else []), capture_output=True, text=True)
        except OSError:
            usd = 0.0  # it never started
            raise
        try:
            d = json.loads(r.stdout)
        except ValueError:
            raise DeeplineError("deepline returned no JSON (exit %s). stderr: %s" % (r.returncode, r.stderr[-1500:]))
        if d.get("amount_usd") is not None:  # None: not settled yet
            usd = float(d["amount_usd"])
    finally:
        COST.append(usd)  # list.append is atomic in CPython
        if book:
            book.settle(allow, usd)
    if not fits(0.0, usd, allow):
        raise DeeplineError("ABORTED: %s was billed %s USD; this call was allowed %s." % (tool, usd, allow_usd))
    if d.get("error"):
        err = d["error"]
        raise DeeplineError("deepline error: %s" % (err.get("message") if isinstance(err, dict) else err))
    path = ((d.get("outputs") or {}).get("json") or {}).get("path")
    if not path:
        raise DeeplineError("deepline output has no outputs.json.path")
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def run_sql(sql, fresh=False):
    out = run_tool(TOOL, {"sql": sql}, fresh=fresh)
    if out.get("truncated"):
        print("warning: result was truncated at the row limit", file=sys.stderr)
    return out.get("rows", [])


def cost():
    return round(sum(COST), 6)


# ---------------------------------------------------------------- counts

def bar_width(count, first):
    """w = round(100*(log10(c)-3)/(log10(first)-3)), clamped to 4..100; 0 for c=0.

    Log scale anchored at 1,000 companies. If the first step is <= 1,000 the
    log formula breaks down, so it falls back to linear (100*c/first).
    """
    if not count or count <= 0:
        return 0
    if not first or first <= 0:
        return 100
    if first <= 1000:
        w = 100.0 * count / first
    else:
        w = 100.0 * (math.log10(max(count, 1)) - 3) / (math.log10(first) - 3)
    return int(max(4, min(100, round(w))))


# The table has ~37.2M rows but ~24.0M distinct domains (franchise locations, duplicate pages).
# Count companies, not rows: one per website; rows without a website, or whose "website" is a
# profile URL with a path (facebook.com/x), count once per LinkedIn page.
COMPANY_KEY = ("CASE WHEN domain LIKE '%/%' THEN LOWER(domain) "
               "ELSE COALESCE(normalized_domain, linkedin_url, company_name) END")


def count_distinct(cond, alias):
    return "COUNT(DISTINCT CASE WHEN %s THEN %s END) AS %s" % (cond, COMPANY_KEY, alias)


def counts_sql(plan):
    comp = compile_plan(plan)
    segs = segments_of(plan)
    cats = plan.get("categories", [])
    parts = [count_distinct(s["where"], "step_%d" % i) for i, s in enumerate(comp["steps"])]
    tam = comp["tam"]
    for j, s in enumerate(segs):
        parts.append(count_distinct("%s AND %s" % (tam, s["cond"]), "seg_%d" % j))
    parts.append(count_distinct("%s AND %s" % (tam, other_cond(segs)), "seg_other"))
    parts.append(count_distinct(comp["broad"], "broad"))
    for k, c in enumerate(cats):
        cc = category_cond(c)
        parts.append(count_distinct("%s AND %s" % (comp["broad"], cc), "cat_broad_%d" % k))
        parts.append(count_distinct("%s AND %s" % (tam, cc), "cat_left_%d" % k))
    parts += [count_distinct(" AND ".join(atoms), alias) for alias, atoms in segment_split_columns(plan, segs)]
    parts.append("COUNT_IF(%s) AS tam_rows" % tam)
    return "SELECT " + ",\n ".join(parts) + "\nFROM companies", comp, segs


# Batched counting. The free table stops a query at about 30 s. One wide counts query is fine for most plans
# (3–7 s), but an applied keyword category repeats its regex in every column, and a widened location or
# industry scans far more rows: tested on b2b-saas-example, confirming "chains" or flipping location made the
# single query time out every time. Batches fix that: each column is its own condition, columns are grouped by
# their first two conditions (which become the batch's WHERE, so only rows that can count are scanned), and a
# batch holds at most BATCH_COLUMNS columns. The WHERE is a prefix of every column's condition, so the
# numbers are identical to the single query's.
SINGLE_MAX_COLUMNS = 40   # more columns than this: go straight to batches
BATCH_COLUMNS = 12        # columns per batch (a whole-table batch of 10 took 18 s; 20 hit the ~30 s timeout)
BATCH_WORKERS = 3         # batches in flight at once
BATCH_STAGGER = 0.4       # seconds between query starts: the free table allows 5 requests a second
RETRYABLE = re.compile(r"timed out|limited to \d+ requests|rate limit|too many requests|\b429\b", re.I)
TIMED_OUT = re.compile(r"timed out", re.I)


def counts_columns(plan):
    """[(alias, atoms, kind)] for every column of counts_sql, in the same order. The condition is
    ' AND '.join(atoms), the exact text counts_sql uses; kind 'rows' is COUNT_IF (tam_rows)."""
    cats = {c["id"]: c for c in plan.get("categories", [])}
    acc, cols = [], []
    for i, f in enumerate(active_filters(plan)):
        acc.append(step_cond(f, cats))
        cols.append(("step_%d" % i, list(acc), "distinct"))
    tam = list(acc) or ["TRUE"]
    broad = [step_cond(f, cats) for f in active_filters(plan) if not is_category_exclusion(f)] or ["TRUE"]
    segs = segments_of(plan)
    cols += [("seg_%d" % j, tam + [sg["cond"]], "distinct") for j, sg in enumerate(segs)]
    cols.append(("seg_other", tam + [other_cond(segs)], "distinct"))
    cols.append(("broad", broad, "distinct"))
    for k, c in enumerate(plan.get("categories", [])):
        cc = category_cond(c)
        cols.append(("cat_broad_%d" % k, broad + [cc], "distinct"))
        cols.append(("cat_left_%d" % k, tam + [cc], "distinct"))
    cols += [(alias, atoms, "distinct") for alias, atoms in segment_split_columns(plan, segs)]
    cols.append(("tam_rows", tam, "rows"))
    return cols, segs


def group_batches(cols, width=BATCH_COLUMNS):
    """[(alias, atoms, kind)] -> [{"where": [atoms], "cols": [(condition, alias, kind)]}]. Columns are grouped by
    their first two conditions (in order of first appearance) and split into batches of `width`."""
    groups = {}
    for alias, atoms, kind in cols:
        g = tuple(atoms[:2]) if len(atoms) >= 2 else tuple(atoms[:1])
        groups.setdefault(g, []).append((" AND ".join(atoms), alias, kind))
    out = []
    for g, items in groups.items():
        for i in range(0, len(items), max(1, width)):
            out.append({"where": [x for x in g if x != "TRUE"], "cols": items[i:i + width]})
    return out


def batch_column(cond, alias, kind="distinct"):
    return ("COUNT_IF(%s) AS %s" % (cond, alias)) if kind == "rows" else count_distinct(cond, alias)


def batch_sql(batch):
    return ("SELECT " + ",\n ".join(batch_column(*c) for c in batch["cols"]) + "\nFROM companies"
            + ("\nWHERE " + " AND ".join(batch["where"]) if batch["where"] else ""))


def run_batches(batches, workers=BATCH_WORKERS, stagger=BATCH_STAGGER, max_tries=4):
    """Run batches in parallel (at most `workers` at once, one start per `stagger` s). A batch that times out is
    split in half and retried; a rate-limit reply is retried after a pause. Returns {alias: int}."""
    import threading
    import time
    vals, errs = {}, []
    lock = threading.Lock()
    queue = [(b, 0) for b in batches]
    last, busy = [0.0], [0]

    def work():
        while True:
            with lock:
                if errs or (not queue and busy[0] == 0):
                    return
                if not queue:
                    item = None
                else:
                    item = queue.pop(0)
                    busy[0] += 1
                    wait = max(0.0, last[0] + stagger - time.time())
                    last[0] = time.time() + wait
            if item is None:
                time.sleep(0.05)
                continue
            batch, tries = item
            try:
                if wait:
                    time.sleep(wait)
                r = (run_sql(batch_sql(batch), fresh=True) if tries else run_sql(batch_sql(batch)))[0]
                with lock:
                    vals.update({str(k).lower(): int(v or 0) for k, v in r.items()})
            except DeeplineError as e:
                msg, cols = str(e), batch["cols"]
                with lock:
                    if RETRYABLE.search(msg) and tries < max_tries:
                        if TIMED_OUT.search(msg) and len(cols) > 1:
                            half = len(cols) // 2
                            queue.append((dict(batch, cols=cols[:half]), tries + 1))
                            queue.append((dict(batch, cols=cols[half:]), tries + 1))
                        else:
                            last[0] = time.time() + 1.5
                            queue.append((batch, tries + 1))
                    else:
                        errs.append(msg[:300])
            finally:
                with lock:
                    busy[0] -= 1
    ts = [threading.Thread(target=work) for _ in range(max(1, min(workers, len(batches))))]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    if errs:
        raise DeeplineError("batched count failed: " + errs[0])
    return vals


LAST_COUNTS_MODE = []  # how the last counts() ran: "single", "batched" or "single→batched" (for timing reports)


def counts(plan, mode="auto"):
    """mode 'auto' (default): one query, as always, unless the plan has more than SINGLE_MAX_COLUMNS columns; if
    that query times out, the same columns are counted in batches. 'single' / 'batched' force one path."""
    import time
    sql, comp, segs = counts_sql(plan)
    cols, _ = counts_columns(plan)
    how = "batched" if mode == "batched" or (mode == "auto" and len(cols) > SINGLE_MAX_COLUMNS) else "single"
    row = None
    if how == "single":
        for attempt in range(3):
            try:
                row = (run_sql(sql, fresh=True) if attempt else run_sql(sql))[0]
                break
            except DeeplineError as e:
                if mode == "single" or not RETRYABLE.search(str(e)):
                    raise
                if TIMED_OUT.search(str(e)):
                    how = "single→batched"
                    break
                time.sleep(1.5)  # rate limited: try the single query again
        else:
            how = "single→batched"
    if row is None:
        row = run_batches(group_batches(cols))
    LAST_COUNTS_MODE[:] = [how]
    return counts_from_row(plan, row, segs)


# ---------------------------------------------------------------- estimated filters (a sampled paid check)
#
# `estimate --apply` writes {field: "estimated", mode: "include", check, by_segment: {segment: {share, n, hits}},
# ci95} into the plan. It is not a condition on the table: from that row on, each segment's count is multiplied
# by its sampled share and the total is the sum, with a stratified 95% range (see ENGINE.md "Estimated filters").

Z95 = 1.959964


def wilson(hits, n, z=Z95):
    """Wilson score interval for a proportion -> (lo, hi)."""
    if n <= 0:
        return 0.0, 1.0
    p = hits / float(n)
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4.0 * n * n)) / d
    return max(0.0, c - h), min(1.0, c + h)


def stratified(strata, z=Z95):
    """strata: [(N, n, hits)] -> (estimate, lo, hi). Estimate = sum N*p; variance = sum N^2 * p~(1-p~)/n * fpc,
    with the Agresti-Coull p~ = (hits+2)/(n+4) so a stratum with 0 or n hits still adds uncertainty, and the finite
    population correction fpc = (N-n)/(N-1)."""
    est, var, wlo, whi = 0.0, 0.0, 0.0, 0.0
    for N, n, hits in strata:
        if N <= 0 or n <= 0:
            continue
        est += N * hits / float(n)
        a, b = wilson(hits, n, z)
        wlo += N * a
        whi += N * b
        pt = (hits + 2.0) / (n + 4.0)
        fpc = max(0.0, (N - n) / float(N - 1)) if N > 1 else 0.0
        var += N * N * pt * (1 - pt) / n * fpc
    se = math.sqrt(var)
    # the normal interval can run past what the per-segment Wilson bounds allow (a segment with 0 or n hits);
    # the sums of those bounds are conservative limits, so clip to them
    return est, min(est, max(wlo, est - z * se)), max(est, min(whi, est + z * se))


def estimated_filters(plan):
    return [f for f in active_filters(plan) if f.get("field") == "estimated"]


RULES_CHECK_ID = "spotcheck-rules"


def is_rules_filter(f):
    """The spot-check ratings as an estimated filter (mode exclude, last in the funnel): by_segment hits = rated
    accounts the rules left out, n = accounts rated; the share kept is 1 - hits/n."""
    return f.get("field") == "estimated" and f.get("mode") == "exclude"


def check_filters(plan):
    """The estimated filters that are checks run per row (the shared sample, the stack, the starter's checks):
    every estimated filter but the spot-check rules."""
    return [f for f in estimated_filters(plan) if not is_rules_filter(f)]


def rules_filter(plan):
    return next((f for f in estimated_filters(plan) if is_rules_filter(f)), None)


def kept_counts(f, b):
    """(n, hits kept in the TAM) of a by_segment entry: hits for a check, n - hits for the rules (hits = left out)."""
    n = int(b.get("n", 0))
    h = int(b.get("hits", round(float(b["share"]) * n)))
    return (n, n - h) if is_rules_filter(f) else (n, h)


def estimate_share(f, seg_name):
    """The sampled share for a segment; a segment the sample didn't have uses the pooled share (hits / n)."""
    b = (f.get("by_segment") or {}).get(seg_name)
    if b:
        n, h = kept_counts(f, b)
        if is_rules_filter(f):
            return (h / float(n) if n else 1.0), n, h, True
        return float(b["share"]), n, h, True
    n = sum(kept_counts(f, x)[0] for x in f["by_segment"].values())
    h = sum(kept_counts(f, x)[1] for x in f["by_segment"].values())
    return (h / float(n) if n else (1.0 if is_rules_filter(f) else 0.0)), n, h, False


def combined_share(ests, seg_name):
    """(share, known): the product of every estimated filter's share for one segment."""
    share, known = 1.0, True
    for f in ests:
        sh, _, _, k = estimate_share(f, seg_name)
        share *= sh
        known = known and k
    return share, known


def split_share(ests, parts, fallback):
    """The effective share of a count whose per-segment split is `parts` [(segment, raw count)]: the segments'
    shares weighted by their counts (a category sitting in a low-share segment gets that segment's share, not the
    overall one). With overlapping segments the weights are the segment counts, as for the total. No split, or an
    empty one: `fallback` (the overall factor)."""
    tot = sum(c for _, c in parts or [])
    if not parts or tot <= 0:
        return fallback
    return sum(combined_share(ests, nm)[0] * c for nm, c in parts) / float(tot)


def segment_split_columns(plan, segs=None):
    """[(alias, atoms)] of the extra per-segment counts an estimated filter needs, so rows after it are scaled
    segment by segment: what each proposed category would remove (catseg_<k>_<j|other>), and any applied step
    after the first estimate whose condition isn't the TAM's (stepseg_<i>_<j|other>; validate puts estimates
    last, so normally none). Empty without an estimated filter or without segments."""
    segs = segments_of(plan) if segs is None else segs
    if not estimated_filters(plan) or not segs:
        return []
    cats = {c["id"]: c for c in plan.get("categories", [])}
    acc, steps, first = [], [], None
    for i, f in enumerate(active_filters(plan)):
        acc.append(step_cond(f, cats))
        steps.append(list(acc))
        if first is None and f.get("field") == "estimated":
            first = i
    tam = list(acc) or ["TRUE"]
    split = [(str(j), sg["cond"]) for j, sg in enumerate(segs)] + [("other", other_cond(segs))]
    cols = []
    for i in range(first, len(steps)):
        if steps[i] != tam:
            cols += [("stepseg_%d_%s" % (i, sj), steps[i] + [sc]) for sj, sc in split]
    proposed = {(f.get("values") or [None])[0] for f in plan["filters"] if is_proposed_filter(f)}
    for k, c in enumerate(plan.get("categories", [])):
        if c["id"] in proposed:
            cc = category_cond(c)
            cols += [("catseg_%d_%s" % (k, sj), tam + [cc, sc]) for sj, sc in split]
    return cols


def row_split(plan, segs, row, prefix):
    """[(segment name, count)] from the row's <prefix>_<j|other> columns, or None if the row doesn't have them."""
    names = [(str(j), s["name"]) for j, s in enumerate(segs)] + [("other", other_name(plan))]
    if not segs or any(("%s_%s" % (prefix, sj)) not in row for sj, _ in names):
        return None
    return [(nm, int(row["%s_%s" % (prefix, sj)] or 0)) for sj, nm in names]


def half_up(x):
    """Round half up (JS Math.round), so tam.py and tam-core.ts give the same numbers."""
    return int(math.floor(x + 0.5))


def round_to(x, digits):
    return math.floor(x * 10 ** digits + 0.5) / 10 ** digits


def fmt_n(x):
    return format(half_up(x), ",")


def apply_estimates(plan, filters, segments, splits=None):
    """Scale the counts in place by the plan's estimated filters. Returns None without one, else
    {total, note, estimate}. filters/segments are counts_from_row's lists (segments before scaling: raw counts).
    splits: {filter index: [(segment, raw count)]} for rows after the estimate whose segment mix isn't the TAM's
    (proposed categories, exact steps after it); each is scaled by its own segments' shares (split_share)."""
    splits = splits or {}
    ests = estimated_filters(plan)
    if not ests:
        return None
    raw_total = None
    for f in filters:
        if f["status"] != "proposed":
            raw_total = f["count_after"]
    raw_total = raw_total or 0
    seg_raw = [(s["name"], s["count"]) for s in segments] or [(other_name(plan), raw_total)]
    raw_sum = sum(c for _, c in seg_raw)
    missing = set()
    for name, _ in seg_raw:
        for f in ests:
            if not estimate_share(f, name)[3]:
                missing.add(name)

    def scale(sub):
        """(segment shares, factor, lo factor, hi factor) for the estimated filters in `sub`: each segment's share
        is the product of theirs (each share was measured given the ones before it, so the product is the joint
        share); the 95% range is the product of each filter's stratified bounds (conservative)."""
        sh = {name: combined_share(sub, name)[0] for name, _ in seg_raw}
        fac = (sum(sh[nm] * c for nm, c in seg_raw) / raw_sum) if raw_sum else (
            sum(sh.values()) / len(sh) if sh else 1.0)
        lo_f, hi_f = 1.0, 1.0
        base = float(raw_sum) or 1.0
        if uses_joint_interval(sub):
            # one shared sample: the range is on the joint pass counts up to this filter, not a product of ranges
            _, lo, hi = stratified([(c,) + joint_counts(sub[-1], name) for name, c in seg_raw])
            return sh, fac, lo / base, hi / base
        if len(sub) > 1 and is_rules_filter(sub[-1]) and uses_joint_interval(sub[:-1]):
            # the spot-check rules, rated on the pool: the joint range before them x the rules' own kept range
            _, lo, hi = stratified([(c,) + joint_counts(sub[-2], name) for name, c in seg_raw])
            _, rlo, rhi = stratified([(c,) + estimate_share(sub[-1], name)[1:3] for name, c in seg_raw])
            return sh, fac, lo / base * rlo / base, hi / base * rhi / base
        for f in sub:
            strata = []
            for name, c in seg_raw:
                _, n, h, _ = estimate_share(f, name)
                strata.append((c, n, h))
            _, lo, hi = stratified(strata)
            lo_f *= lo / base
            hi_f *= hi / base
        return sh, fac, lo_f, hi_f

    seg_share, factor, lo_f, hi_f = scale(ests)
    total = half_up((raw_total * factor))
    # with overlapping segments raw_sum > raw_total; rescale the range to the total
    lo_t, hi_t = half_up((raw_total * lo_f)), half_up((raw_total * hi_f))
    lo_t, hi_t = min(lo_t, total), max(hi_t, total)
    # scale rows from the first estimated filter on; each row by the estimated filters up to it, so every
    # estimated row shows its own cumulative count (VC row: exact x VC share; PLG row: that x PLG|VC share)
    first = next(i for i, f in enumerate(filters) if f.get("field") == "estimated" and f["status"] != "proposed")
    est_ids = {f["id"] for f in ests}
    labels, upto, scales = [], [], {}
    by_id = {f["id"]: f for f in ests}
    for i, f in enumerate(filters):
        if i < first:
            continue
        if f.get("id") in est_ids and f["status"] != "proposed":
            upto.append(by_id[f["id"]])
        key = tuple(x["id"] for x in upto)
        if key not in scales:
            scales[key] = scale(upto) if len(upto) < len(ests) else (seg_share, factor, lo_f, hi_f)
        _, fac_i, lo_i, hi_i = scales[key]
        eff = split_share(upto, splits.get(i), fac_i)
        if f["status"] == "proposed":
            raw = f["would_remove"]
            f["would_remove"] = half_up((raw * eff))
            f["would_remove_unscaled"] = raw
            f["note"] = ("Proposed, not applied yet: excluding it would remove about %s companies from the total "
                         "(scaled by %s sampled share, %d%%)." % (
                             fmt_n(f["would_remove"]), "its segments'" if i in splits else "the",
                             half_up(eff * 100)))
            continue
        raw = f["count_after"]
        f["count_after_unscaled"] = raw
        f["count_after"] = half_up((raw * eff))
        f["status"] = "approximate"
        rel = (eff / fac_i) if fac_i else 1.0
        rng = "95%% range %s–%s" % (fmt_n(raw * lo_i * rel), fmt_n(max(raw * hi_i * rel, f["count_after"])))
        if f.get("field") == "estimated" and is_rules_filter(by_id[f["id"]]):
            pf = by_id[f["id"]]
            labels.append(f["label"])
            f["note"] = ("Estimated from your spot check: your rules left out %s of %s rated accounts. %s." % (
                sum(int(b.get("hits", 0)) for b in pf["by_segment"].values()),
                sum(int(b.get("n", 0)) for b in pf["by_segment"].values()), rng))
            f["by_segment"] = pf["by_segment"]
            f["mode"] = "exclude"
            if pf.get("conditional_on"):
                f["conditional_on"] = list(pf["conditional_on"])
        elif f.get("field") == "estimated":
            pf = by_id[f["id"]]
            labels.append(f["label"])
            given = [by_id[x]["label"] for x in pf.get("conditional_on") or [] if x in by_id]
            f["note"] = ("Estimated from a sample: %s of %s%s passed. %s." % (
                sum(int(b.get("hits", 0)) for b in pf["by_segment"].values()),
                sum(int(b.get("n", 0)) for b in pf["by_segment"].values()),
                (" sampled companies that are %s also" % " and ".join(plain_est_label(g) for g in given)) if given
                else " sampled companies", rng))
            f["by_segment"] = pf["by_segment"]
            if given:
                f["conditional_on"] = list(pf["conditional_on"])
        else:
            f["note"] = ((f.get("note") + " ") if f.get("note") else "") + "Scaled by the sampled share; %s." % rng
    first_n = next((f["count_after"] for f in filters if f["status"] != "proposed"), None)
    for i, f in enumerate(filters):
        if i >= first and f["status"] != "proposed":
            f["w"] = bar_width(f["count_after"], first_n)
    for s in segments:
        s["count_unscaled"] = s["count"]
        s["count"] = half_up((s["count"] * seg_share[s["name"]]))
        s["status"] = "approximate"
        s["share"] = round_to(seg_share[s["name"]], 4)
    note = ("%s %s estimated from a sample, so the total is %s (95%% range %s–%s)." % (
        " and ".join(labels), "is" if len(labels) == 1 else "are", fmt_n(total), fmt_n(lo_t), fmt_n(hi_t)))
    if missing:
        note += " Segment%s %s weren't in the sample, so they use the pooled share; re-run `estimate`." % (
            "" if len(missing) == 1 else "s", ", ".join(sorted(missing)))
    return {"total": total, "note": note,
            "estimate": {"factor": round_to(factor, 6), "total": total, "ci95": [lo_t, hi_t], "unscaled_total": raw_total,
                         "filters": [f["id"] for f in ests], "segments_not_sampled": sorted(missing)}}


def plain_est_label(label):
    """'Venture-backed (estimated)' -> 'venture-backed', for notes like '12 of the 54 sampled companies that are venture-backed'."""
    t = re.sub(r"\s*\(estimated\)\s*$", "", str(label or ""), flags=re.I).strip()
    return t[:1].lower() + t[1:] if t[:2] != t[:2].upper() else t

def category_removes(filters, categories):
    """One number per category, the same one its funnel row shows: `removes` on the category is the proposed row's
    would_remove, or for an applied row that excludes only this category, how many that step took out (the count
    before it minus the count after it). removes_status: 'approximate' when an estimated filter scaled it, else
    'measured'. Several rows each holding one category get one number each; a row with several categories gives
    none of them a number (it can't be split)."""
    by_id = {c["id"]: c for c in categories}
    prev = None
    for f in filters:
        one = f.get("field") == "category" and f.get("mode") == "exclude" and len(f.get("values") or []) == 1
        c = by_id.get((f.get("values") or [None])[0]) if one else None
        if f["status"] == "proposed":
            if c is not None:
                c["removes"] = f["would_remove"]
                c["removes_status"] = "approximate" if "would_remove_unscaled" in f else "measured"
            continue
        if c is not None and prev is not None and f.get("count_after") is not None:
            c["removes"] = max(0, prev - f["count_after"])
            c["removes_status"] = "approximate" if "count_after_unscaled" in f else "measured"
        prev = f.get("count_after")


def counts_from_row(plan, row, segs):
    """The counts output from one result row (step_i, seg_j, seg_other, broad, cat_broad_k, cat_left_k, tam_rows).
    Shared by `counts` and the page's preloaded scenarios, so both give the same numbers."""
    row = {str(k).lower(): v for k, v in row.items()}
    cats = {c["id"]: c for c in plan.get("categories", [])}
    cat_index = {c["id"]: k for k, c in enumerate(plan.get("categories", []))}
    filters, first, i = [], None, 0
    splits = {}  # filter index -> [(segment, raw count)], for rows after an estimate (apply_estimates)
    for f in plan["filters"]:
        if is_proposed_filter(f):
            cid = f["values"][0]
            would = int(row["cat_left_%d" % cat_index[cid]])
            sp = row_split(plan, segs, row, "catseg_%d" % cat_index[cid])
            if sp is not None:
                splits[len(filters)] = sp
            out = {k: f[k] for k in ("id", "field", "mode", "values") if k in f}
            out.update(label=f.get("label") or auto_label(f, cats), count_after=None, w=0, status="proposed",
                       would_remove=would,
                       note="Proposed, not applied yet: excluding it would remove about %s companies from the "
                            "total." % format(would, ","))
            for k in ("inferred", "evidence"):
                if k in f:
                    out[k] = f[k]
            filters.append(out)
            continue
        n = int(row["step_%d" % i])
        sp = row_split(plan, segs, row, "stepseg_%d" % i)
        if sp is not None:
            splits[len(filters)] = sp
        i += 1
        first = n if first is None else first
        _, meta = filter_cond(f, cats)
        out = {k: f[k] for k in ("id", "field", "mode", "values") if k in f}
        out.update(label=f.get("label") or auto_label(f, cats), count_after=n, w=bar_width(n, first),
                   status=meta["status"], note=meta["note"])
        for k in ("inferred", "evidence"):
            if k in f:
                out[k] = f[k]
        filters.append(out)
    applied = [f for f in filters if f["status"] != "proposed"]
    total = applied[-1]["count_after"] if applied else None
    segments, approx_seg = [], False
    for j, s in enumerate(segs):
        segments.append({"name": s["name"], "count": int(row["seg_%d" % j]), "rule": s["rule"], "status": s["status"]})
        approx_seg = approx_seg or s["status"] != "measured"
    other = int(row["seg_other"])
    if segs and other:
        segments.append({"name": other_name(plan), "count": other, "rule": "everything not in a segment above",
                         "status": "measured"})
    overlap = sum(s["count"] for s in segments) - (total or 0)
    methods = sorted(set(s["by"] or "sql" for s in segs))
    if not segs:
        seg_note = None
    elif methods == ["industry"]:
        seg_note = "Segments are exact industry matches; '%s' is everything else." % other_name(plan)
    else:
        seg_note = ("Segments use %s. Keyword-matched segments are approximate; '%s' is everything "
                    "the segments don't match." % (" and ".join(
                        {"industry": "exact industry values", "sql": "name-keyword rules",
                         "name_keywords": "name keywords", "location": "locations", "size": "size bands"}.get(m, m)
                        for m in methods), other_name(plan)))
    if overlap > 0:
        seg_note = (seg_note or "") + " Some companies match more than one segment (%s overlap), so the segments add up to more than the total." % format(overlap, ",")
    approx = [f for f in applied if f["status"] != "measured" and f["field"] != "estimated"]  # estimates: below
    total_status = "approximate" if approx else "measured"
    total_note = None
    if approx:
        rule_based = [f["label"] for f in approx if f["field"] in ("category", "name_keywords", "custom")]
        other = [f for f in approx if f["field"] not in ("category", "name_keywords", "custom")]
        bits = []
        if rule_based:
            bits.append("%s %s matched by rules on the name, industry or website, not by a field in the data."
                        % (" and ".join(rule_based), "is" if len(rule_based) == 1 else "are"))
        bits += [f["note"] or ("%s is approximate." % f["label"]) for f in other]
        total_note = "Approximate: " + " ".join(bits)
    categories = []
    for k, c in enumerate(plan.get("categories", [])):
        categories.append({
            "id": c["id"], "label": c.get("label", c["id"]), "kind": c.get("kind", "other"),
            "description": c.get("description"), "rule": category_rule(c), "examples": c.get("examples", []),
            "inferred": c.get("inferred", True), "status": category_status(c),
            "accuracy": c.get("accuracy", "approximate"), "keep_domains": c.get("keep_domains", []),
            "count": int(row["cat_broad_%d" % k]),            # in the market before category exclusions
            "count_left_in_tam": int(row["cat_left_%d" % k]),  # still in the final TAM
            "excluded": any(f["field"] == "category" and f["mode"] == "exclude" and c["id"] in f.get("values", [])
                            for f in active_filters(plan)),
        })
        for k2 in ("note", "preview", "ambiguity"):
            if c.get(k2):
                categories[-1][k2] = c[k2]
    est = apply_estimates(plan, filters, segments, splits)
    if est:
        total = est["total"]
        total_status = "approximate"
        total_note = ((total_note + " ") if total_note else "Approximate: ") + est["note"]
        approx = approx or [True]
    category_removes(filters, categories)
    status = "approximate" if (approx or approx_seg) else "measured"
    notes = [n for n in (total_note, seg_note) if n]
    out = {"status": status, "note": " ".join(notes) or None, "total": total, "total_status": total_status,
           "total_note": total_note, "broad_total": int(row["broad"]), "tam_rows": int(row.get("tam_rows") or 0),
           "data_note": DATA_NOTE, "filters": filters,
           "segments": segments, "segments_note": seg_note, "categories": categories, "cost_usd": cost()}
    if est:
        out["estimate"] = est["estimate"]
    return out


# ---------------------------------------------------------------- catalog

def catalog(plan):
    cats = {c["id"]: c for c in plan.get("categories", [])}
    by_field = {}
    for f in active_filters(plan):
        by_field.setdefault(f["field"], []).append(step_cond(f, cats))
    loc = by_field.get("location", [])
    size = by_field.get("size", [])
    ind = by_field.get("industry", [])
    inc_countries = []
    for f in active_filters(plan):
        if f["field"] == "location" and f["mode"] == "include":
            for v in f["values"]:
                inc_countries.append(str(v).lower().split(",")[-1].strip())
    inc_countries = list(dict.fromkeys(inc_countries))

    ind_rows = run_sql("SELECT industry AS v, COUNT(DISTINCT " + COMPANY_KEY + ") AS n FROM companies WHERE %s AND industry IS NOT NULL "
                       "GROUP BY 1 ORDER BY n DESC LIMIT %d" % (where_all(loc + size), int(plan.get("catalog_industries", 60))))
    ctry_rows = run_sql("SELECT " + COUNTRY_SQL + " AS v, COUNT(DISTINCT " + COMPANY_KEY + ") AS n FROM companies "
                        "WHERE %s AND location IS NOT NULL GROUP BY 1 ORDER BY n DESC LIMIT 30" % where_all(size + ind))
    state_rows = []
    if inc_countries:
        state_rows = run_sql(
            "SELECT " + STATE_SQL + " || ', ' || " + COUNTRY_SQL + " AS v, COUNT(DISTINCT " + COMPANY_KEY + ") AS n "
            "FROM companies WHERE %s AND %s AND ARRAY_SIZE(SPLIT(location, ',')) >= 3 GROUP BY 1 "
            "ORDER BY n DESC LIMIT 120" % (where_all(size + ind), location_cond(inc_countries)))
    size_rows = run_sql("SELECT employee_count AS v, COUNT(DISTINCT " + COMPANY_KEY + ") AS n FROM companies WHERE %s GROUP BY 1"
                        % where_all(loc + ind))
    sizes = {int(r["v"]): int(r["n"]) for r in size_rows if r["v"] is not None}

    def loc_label(v):
        parts = [p.strip() for p in v.split(",")]
        return ", ".join(title(p) for p in parts)

    selected_inds = {str(v).lower() for f in active_filters(plan) if f["field"] == "industry" for v in f["values"]}
    ind_opts = [{"value": r["v"], "label": title(r["v"]), "count": int(r["n"])} for r in ind_rows]
    have = {o["value"] for o in ind_opts}
    missing = sorted(selected_inds - have)
    if missing:  # chosen values outside the top list still get a real count (one more free query)
        extra = run_sql("SELECT industry AS v, COUNT(DISTINCT " + COMPANY_KEY + ") AS n FROM companies WHERE %s AND %s "
                        "GROUP BY 1" % (where_all(loc + size), industry_cond(missing)))
        got = {str(r["v"]).lower(): int(r["n"]) for r in extra if r["v"] is not None}
        for v in missing:
            ind_opts.append({"value": v, "label": title(v), "count": got.get(v, 0)})
    for o in ind_opts:
        o["selected"] = o["value"] in selected_inds
    ind_opts.sort(key=lambda o: (not o["selected"], -(o["count"] or 0)))  # the ICP's own industries first
    fields = {
        "location": {"label": "Location", "control": "multi", "modes": ["include", "exclude"],
                     "help": "Where the company is headquartered. Pick a country, or a state/province.",
                     "options": [{"value": r["v"], "label": title(r["v"]), "count": int(r["n"]), "kind": "country"}
                                 for r in ctry_rows if r["v"]] +
                                [{"value": r["v"], "label": loc_label(r["v"]), "count": int(r["n"]), "kind": "state"}
                                 for r in state_rows if r["v"] and r["v"].split(",")[0].strip()]},
        "industry": {"label": "Industry", "control": "multi", "modes": ["include", "exclude"],
                     "help": "LinkedIn-style industry label. About 1 in 6 companies has none and only shows up "
                             "when industry isn't filtered.",
                     "options": ind_opts},
        "size": {"label": "Company size", "control": "bands", "modes": ["include", "exclude"],
                 "help": "Employees, in the bands the data stores. Ranges inside a band (like 51–100) can't be "
                         "counted, and 1–10 also holds companies of unknown size.",
                 "options": [{"value": b[0], "label": b[4], "count": sizes.get(b[3], 0)} for b in BANDS]},
        "founded": {"label": "Founded", "control": "year_range", "modes": ["include", "exclude"],
                    "help": "Year founded. Companies with no year on file drop out of an 'Include only' range."},
        "name_keywords": {"label": "Name contains", "control": "keywords", "modes": ["include", "exclude"],
                          "help": "Words in the company name. Approximate: names don't always say what a company does."},
        "domains": {"label": "Specific companies", "control": "domains", "modes": ["exclude", "include"],
                    "help": "Paste domains, e.g. your customers or a do-not-contact list."},
        "category": {"label": "Category", "control": "categories", "modes": ["exclude", "include"],
                     "help": "Named groups Claude defines, like Competitors.",
                     "options": [{"value": c["id"], "label": c.get("label", c["id"]), "kind": c.get("kind", "other")}
                                 for c in plan.get("categories", [])]},
    }
    return {"fields": fields, "cost_usd": cost()}


def category_status(c):
    return c.get("status", "proposed")


def pooled_share(plan):
    share = 1.0
    for f in estimated_filters(plan):
        share *= filter_share(f)
    return share


def normalize_or_none(d):
    try:
        return normalize_domain(d or "")
    except PlanError:
        return None


def filter_share(f):
    """A filter's pooled share kept in the TAM (hits / n over its segments; the rules: 1 - left out / rated):
    P(it | the ones before it)."""
    n = sum(kept_counts(f, b)[0] for b in f["by_segment"].values())
    h = sum(kept_counts(f, b)[1] for b in f["by_segment"].values())
    return (h / float(n)) if n else 1.0


# ---------------------------------------------------------------- spend threshold (no per-step approval)

THRESHOLD_USD = 10.0


def fits(spent, est_usd, threshold):
    """A free step always fits; a paid one needs money left. The tolerance only absorbs rounding, so it never lets a
    positive cost through a $0 or used-up threshold (tam-core.ts fitsBudget, tam_inline.fits)."""
    return est_usd <= 0 or (threshold - spent > 1e-9 and spent + est_usd <= threshold + 1e-9)


def gate(est_usd, spent, threshold):
    """Paid steps just run unless the whole run would pass the threshold (default $10).

    Returns (ok, room): `room` = threshold - spent is the safety stop for this step.
    """
    room = round(threshold - spent, 6)
    return fits(spent, est_usd, threshold), room


class Allowance:
    """The money a parallel step may still spend. `hold(usd)` reserves a call's worst case, or returns False when it
    can't fit; while other calls hold the money it waits for them to settle. `limit` is compared with cost(), which
    counts everything this run has paid, so it is threshold - spent and never moves."""

    def __init__(self, limit):
        import threading
        self.limit, self.held, self.cond = limit, 0.0, threading.Condition()

    def hold(self, usd):
        with self.cond:
            while fits(cost(), usd, self.limit):
                if self.held <= 1e-9 or fits(cost() + self.held, usd, self.limit):
                    self.held += usd
                    return True
                self.cond.wait()
            return False

    def release(self, usd):
        with self.cond:
            self.held = max(0.0, self.held - usd)
            self.cond.notify_all()


def next_threshold(need, threshold):
    """The limit to suggest. Under $10 the user chose a tight one, so cover this step plus 10%, not an extra $5."""
    return max(0.01, math.ceil(need * 110 - 1e-9) / 100) if threshold < THRESHOLD_USD else math.ceil(need + 5)


def over_threshold(quote, spent, threshold):
    need = spent + quote["est_usd"]
    return {"quote": quote, "ran": False, "needs_approval": True, "spent_usd": spent, "threshold_usd": threshold,
            "reason": "This step (about $%.2f) would bring the run to $%.2f, over the $%.2f threshold."
                      % (quote["est_usd"], need, threshold),
            "suggested_threshold": next_threshold(need, threshold), "cost_usd": 0}
SHARED_HOSTS = ["vercel.app", "netlify.app", "github.io", "herokuapp.com", "pages.dev", "web.app", "firebaseapp.com",
                "onrender.com", "wixsite.com", "squarespace.com", "webflow.io", "framer.website", "carrd.co",
                "weebly.com", "wordpress.com", "blogspot.com", "myshopify.com", "glitch.me", "replit.app"]


def joint_counts(f, seg):
    """(joint_n, joint_hits) of an estimated filter for one segment (a segment the sample lacks: pooled), or None
    when the filter has no joint counts (estimated alone, or before joint estimates). Pure (tam-core.ts jointCounts)."""
    by = f.get("by_segment") or {}
    if not by or any("joint_n" not in b for b in by.values()):
        return None
    b = by.get(seg)
    if b:
        return int(b["joint_n"]), int(b["joint_hits"])
    return sum(int(x["joint_n"]) for x in by.values()), sum(int(x["joint_hits"]) for x in by.values())


def uses_joint_interval(sub):
    """The 95% range of the estimated filters `sub` (in funnel order) comes from the last one's joint counts when it
    has them and was measured given exactly the ones before it. Pure (tam-core.ts usesJointInterval)."""
    last = sub[-1]
    return (joint_counts(last, "") is not None and
            sorted(last.get("conditional_on") or []) == sorted(x["id"] for x in sub[:-1]))


def plain_label(f, lower=False):
    """An estimated filter's label without '(estimated)'; lower=True lower-cases the first letter of a word that
    isn't an acronym (Venture-backed -> venture-backed, SaaS stays)."""
    t = re.sub(r"\s*\(estimated\)\s*$", "", str(f.get("label") or f.get("check_id") or ""))
    if lower and t and not any(ch.isupper() for ch in t.split()[0][1:]):
        t = t[0].lower() + t[1:]
    return t
