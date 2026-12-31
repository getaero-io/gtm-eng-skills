#!/usr/bin/env python3
"""Build the LinkedIn network map page from a run of templates/linkedin-person-network.play.ts,
or from one or more runs of templates/linkedin-network-map.play.ts.

Usage: python3 -I linkedin_network_map.py RESULT.json [RESULT.json ...] --out PAGE.html

RESULT.json is what `deepline runs get <run-id> --full --out RESULT.json` writes.
The page is one file with the photos inside it, because LinkedIn image links expire.

How the paths on a company map are drawn:
- Only two-way engagement counts, and a line always climbs to a higher title.
- A person's path is the one whose weakest step is strongest. A step scores its two-way
  strength, lowered for each level it skips and raised 25% when both titles share a specialty.
- One red line crosses each level: the strongest. The next strongest (up to 2) are yellow.
"""
import argparse
import base64
import concurrent.futures as futures
import json
import os
import re
import sys
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATES = os.path.join(HERE, "..", "templates")
PERSON_MAP = {"both": 9, "oneWay": 4, "listed": 40}  # people drawn on each side, and two-way ties in the table
BANDS = ["Managers and ICs", "Leads and senior managers", "Directors", "Heads and senior directors", "VPs", "C-level"]
SPECIALTY = {
    "search": r"\b(seo|geo|aeo)\b", "demand": r"demand|\babm\b", "performance": r"performance|\bpaid\b", "events": r"\bfield\b|\bevents?\b",
    "brand": r"brand|content|creator|social", "product marketing": r"product market|\bpmm\b",
    "sales development": r"sales development|\b[sb]dr\b|outbound", "operations": r"operations|\bops\b|analytics|bizops",
    "international": r"\bemea\b|\bapac\b|international|global", "partnerships": r"partner", "sales": r"account executive|\bgtm\b|revenue|^sales|vp sales",
    "security": r"security|\bgrc\b|compliance", "infrastructure": r"infrastructure|platform|\bsre\b|devops|reliability",
    "data": r"\bdata\b|machine learning|\b(ai|ml)\b", "product": r"\bproduct (manager|management|lead)\b", "design": r"\bdesign(er)?\b|\bux\b",
    "finance": r"finance|\bfp&a\b|account(ing|ant)|treasury", "people": r"\bpeople\b|\bhr\b|human resources|talent",
}
RED, YELLOW, BLUE = 2, 1, 0
MAX_IMAGE_BYTES = 1_500_000
IMAGE_TYPES = ((b"\x89PNG", "png"), (b"\xff\xd8\xff", "jpeg"), (b"GIF8", "gif"))


def read_result(path):
    """The play's own output, whether the file is that output or the run document around it."""
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    for found in (doc, doc.get("result"), (doc.get("run") or {}).get("result"), doc.get("output")):
        if isinstance(found, dict) and isinstance(found.get("people"), list) and (
                isinstance(found.get("pairs"), list) or found.get("kind") == "person"):
            return found
    sys.exit(f"{path} has no complete result. Save it with: deepline runs get <run-id> --full --out {path}")


def specialties(title):
    return {name for name, pattern in SPECIALTY.items() if re.search(pattern, title.lower())}


def certainty(line):
    """2 = both engage a lot, 1 = real back and forth, 0 = light or mostly one-sided."""
    least = min(line["up"], line["down"])
    if line["w"] >= 20 and least >= 5:
        return 2
    return 1 if line["w"] >= 10 and least >= 3 else 0


def color(lines, people, target):
    """Set c on each line: red for the strongest across each level, yellow for the next, blue for the rest."""
    levels = sorted({people[n["id"]]["band"] for n in lines}, reverse=True)

    def column(person):
        return 0 if person == target else levels.index(people[person]["band"]) + 1

    def rank(line):
        return line["sure"], line["w"]

    for line in lines:
        line["sure"], line["c"] = certainty(line), BLUE
    open_gaps = set(range(1, len(levels) + 1))  # gap k sits between column k-1 and column k
    for gap in range(1, len(levels) + 1):
        if gap not in open_gaps:
            continue
        crossing = [n for n in lines if column(n["to"]) < gap <= column(n["id"])
                    and set(range(column(n["to"]) + 1, column(n["id"]) + 1)) <= open_gaps]
        if crossing:
            best = max(crossing, key=rank)
            best["c"] = RED
            open_gaps -= set(range(column(best["to"]) + 1, column(best["id"]) + 1))
    for gap in range(1, len(levels) + 1):
        rest = sorted((n for n in lines if column(n["id"]) == gap and n["c"] != RED), key=rank, reverse=True)
        for line in rest[:min(2, (len(rest) + 1) // 2)]:
            line["c"] = YELLOW


def climbs(people, pairs):
    """For each person, their two-way ties to someone with a higher title."""
    up = {}
    for p in pairs:
        a, b, a_to_b, b_to_a = p["a"], p["b"], p["aToB"], p["bToA"]
        if a not in people or b not in people or not a_to_b or not b_to_a or people[a]["band"] == people[b]["band"]:
            continue
        if people[a]["band"] > people[b]["band"]:
            a, b, a_to_b, b_to_a = b, a, b_to_a, a_to_b
        skipped = people[b]["band"] - people[a]["band"] - 1
        shared = specialties(people[a]["title"]) & specialties(people[b]["title"])
        score = p["strength"] / (1 + 0.25 * skipped) * (1.25 if shared else 1)
        up.setdefault(a, []).append({"to": b, "w": p["strength"], "up": a_to_b, "down": b_to_a, "s": score})
    return up


def paths_to(target, people, up):
    best = {target: (float("inf"), None)}
    for person in sorted(people.values(), key=lambda p: -p["band"]):  # everyone above is settled first
        if person["band"] >= people[target]["band"]:
            continue
        ways = [(min(t["s"], best[t["to"]][0]), t["s"], t) for t in up.get(person["id"], []) if t["to"] in best]
        if ways:
            weakest, _, tie = max(ways, key=lambda w: w[:2])
            best[person["id"]] = (weakest, tie)
    lines = [{"id": i, "to": t["to"], "w": t["w"], "up": t["up"], "down": t["down"], "score": round(s, 1)}
             for i, (s, t) in best.items() if t]
    color(lines, people, target)
    return lines


def company(result):
    people = {p["id"]: dict(p) for p in result["people"]}
    leaders = sorted((p for p in people.values() if p.get("leader")), key=lambda p: -p["band"])
    if not leaders:
        sys.exit(f"No decision makers in the {result.get('company')} result.")
    up = climbs(people, result["pairs"])
    paths = {p["id"]: paths_to(p["id"], people, up) for p in leaders}
    for p in leaders:
        p["reach"] = len(paths[p["id"]])
    ties = [{"a": p["a"], "b": p["b"], "ab": p["aToB"], "ba": p["bToA"], "w": p["strength"]} for p in result["pairs"]
            if p["a"] in people and p["b"] in people and p["aToB"] and p["bToA"]]
    # One-way ties are drawn on the network only. climbs() never sees them, so they can't make a path.
    ties += [{"a": t["from"], "b": t["to"], "ab": t["points"], "ba": 0, "w": t["points"]} for t in result.get("oneWay", [])
             if t["from"] in people and t["to"] in people]
    shown = {p["id"] for p in leaders} | {line["id"] for lines in paths.values() for line in lines} | {t[k] for t in ties for k in "ab"}
    return {"name": result["company"], "fn": result["function"], "checked": result["checkedAt"], "days": result["lookbackDays"],
            "leaders": [p["id"] for p in leaders], "people": {i: people[i] for i in people if i in shown}, "paths": paths, "ties": ties}


def linkedin_image(url):
    u = urllib.parse.urlparse(url)
    return u.scheme == "https" and (u.hostname or "").endswith(".licdn.com")


class LinkedInOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, newurl) if linkedin_image(newurl) else None


def fetch(url):
    """A data: URL for a LinkedIn image, or an empty string."""
    if not linkedin_image(url):
        return ""
    try:
        request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.build_opener(LinkedInOnly).open(request, timeout=20) as response:
            raw = response.read(MAX_IMAGE_BYTES + 1)
    except (OSError, ValueError):
        return ""
    kind = next((k for magic, k in IMAGE_TYPES if raw.startswith(magic)), "webp" if raw[8:12] == b"WEBP" else "")
    return f"data:image/{kind};base64," + base64.b64encode(raw).decode() if kind and len(raw) <= MAX_IMAGE_BYTES else ""


def embed_images(people):
    slots = [(p, field) for p in people for field in ("photo", "banner") if p.get(field)]
    with futures.ThreadPoolExecutor(8) as pool:
        images = list(pool.map(lambda slot: fetch(slot[0][slot[1]]), slots))
    for (person, field), image in zip(slots, images):
        person[field] = image
    return sum(map(bool, images)), len(images)


def build(results):
    companies = {}
    for result in results:
        key = re.sub(r"[^a-z0-9]+", "", f"{result['domain']}{result['function']}".lower())
        companies[key] = company(result)
    return {"bands": BANDS, "order": list(companies), "co": companies}


def network(result):
    """One person's network, with photos kept only for the people drawn on the map."""
    if not result["people"]:
        sys.exit(f"No LinkedIn activity found around {result['person']['name']} in {result['lookbackDays']} days.")
    def total(counts):
        return sum(counts.values())
    left = {"both": PERSON_MAP["both"], "gave": PERSON_MAP["oneWay"], "got": PERSON_MAP["oneWay"]}
    for p in [result["person"], *result["people"]]:
        p["url"] = p["url"] if re.match(r"https://([a-z]+\.)?linkedin\.com/in/", p.get("url", "")) else ""
    for p in result["people"]:
        side = "both" if total(p["gave"]) and total(p["got"]) else "gave" if total(p["gave"]) else "got"
        left[side] -= 1
        if left[side] < 0:
            p["photo"] = ""
    return {**result, "show": PERSON_MAP}


def write_page(template, data, out):
    with open(os.path.join(TEMPLATES, template), encoding="utf-8") as f:
        page = f.read().replace("/*DATA*/", json.dumps(data).replace("<", "\\u003c"))
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, "w", encoding="utf-8") as f:
        f.write(page)


def main():
    parser = argparse.ArgumentParser(description="Build the LinkedIn network map page.")
    parser.add_argument("results", nargs="+", help="one person result, or one result per company")
    parser.add_argument("--out", required=True, help="the HTML file to write")
    args = parser.parse_args()
    results = [read_result(path) for path in args.results]
    if any(r.get("kind") == "person" for r in results):
        if len(results) > 1:
            sys.exit("A person's map takes one result file. Build one page for each person.")
        data = network(results[0])
        got, wanted = embed_images([data["person"], *data["people"]])
        write_page("linkedin-person-network.html", data, args.out)
        print(data["status"])
        for p in [p for p in data["people"] if p["both"]][:5]:
            print(f"  {p['name']}: {sum(p['gave'].values())} given, {sum(p['got'].values())} received")
    else:
        data = build(results)
        got, wanted = embed_images([p for c in data["co"].values() for p in c["people"].values()])
        write_page("linkedin-network-map.html", data, args.out)
        for c in data["co"].values():
            reached = [i for i in c["leaders"] if c["people"][i]["reach"]]
            print(f"{c['name']}: {len(c['leaders'])} decision makers, {len(reached)} with a two-way path")
            for i in reached:
                print(f"  {c['people'][i]['name']}: {c['people'][i]['reach']} people lead there")
    print(f"{got} of {wanted} photos and banners saved in the page")
    print(os.path.abspath(args.out))


if __name__ == "__main__":
    main()
