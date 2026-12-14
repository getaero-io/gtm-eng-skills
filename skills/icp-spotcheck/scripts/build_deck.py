#!/usr/bin/env python3
"""Turn icp-deck-cards output into a publishable ICP spot check deck folder.

Usage:
  python3 build_deck.py <cards-output.json> <out-dir> [--keep-thin]

People with too little to judge (no LinkedIn details, no company summary, and no role plus company) are left out
unless --keep-thin is given: a card that shows only a name teaches the filter nothing.

<cards-output.json> is the file `deepline run icp-deck-cards ... --json-out` wrote (it holds {"cards": [...]}),
or a plain JSON list of card rows. The script copies templates/deck/index.html into <out-dir>, downloads every
photo, banner and logo into <out-dir>/img (Claude artifacts block images from other sites), shrinks them, writes
<out-dir>/cards.json, and prints the file list to publish with the artifact.
"""
import concurrent.futures as cf
import hashlib
import json
import os
import shutil
import subprocess
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(HERE, "..", "templates", "deck", "index.html")
SIZES = {"photo": 192, "logo": 96, "banner": 900}


def load_cards(path):
    data = json.load(open(path))
    if isinstance(data, list):
        return data
    for key in ("cards",):
        if isinstance(data.get(key), list):
            return data[key]
        if isinstance(data.get("result"), dict) and isinstance(data["result"].get(key), list):
            return data["result"][key]
    raise SystemExit("No cards found in " + path)


def shrink(path, px):
    if shutil.which("sips"):  # macOS
        subprocess.run(["sips", "-s", "format", "jpeg", "-Z", str(px), path, "--out", path], capture_output=True)
        return
    try:
        from PIL import Image  # optional
        im = Image.open(path).convert("RGB")
        im.thumbnail((px, px))
        im.save(path, "JPEG", quality=85)
    except Exception:
        pass  # keep the original file


def fetch(job):
    url, dest, px = job
    if os.path.exists(dest):
        return True
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=20) as r, open(dest, "wb") as f:
            f.write(r.read())
        shrink(dest, px)
        return True
    except Exception:
        return False


def has_enough(c):
    """A card is worth reviewing only if it says who the person is and where they work."""
    return bool(c.get("enriched") or c.get("what_they_do") or (c.get("title") and c.get("company")))


def main():
    args = [a for a in sys.argv[1:] if a != "--keep-thin"]
    if len(args) != 2:
        raise SystemExit(__doc__)
    cards, out = load_cards(args[0]), args[1]
    if "--keep-thin" not in sys.argv:
        thin = [c for c in cards if not has_enough(c)]
        cards = [c for c in cards if has_enough(c)]
        if thin:
            print(f"left out {len(thin)} people with too little to judge (no role or company found): " + ", ".join(str(c.get("person_name") or c.get("key")) for c in thin), file=sys.stderr)
    os.makedirs(os.path.join(out, "img"), exist_ok=True)
    shutil.copyfile(TEMPLATE, os.path.join(out, "index.html"))

    jobs = []
    for c in cards:
        c.setdefault("id", c.get("key"))
        for kind in ("photo", "banner", "logo"):
            url = c.pop(kind + "_url", "") or ""
            if not url.startswith("https://"):
                continue
            name = f"{kind[0]}-{hashlib.sha1(url.split('?')[0].encode()).hexdigest()[:16]}.jpg"
            c[kind] = "img/" + name
            jobs.append((url, os.path.join(out, "img", name), SIZES[kind]))
    with cf.ThreadPoolExecutor(8) as ex:
        ok = dict(zip([j[1] for j in jobs], ex.map(fetch, jobs)))
    for c in cards:
        for kind in ("photo", "banner", "logo"):
            if c.get(kind) and not ok.get(os.path.join(out, c[kind])):
                c.pop(kind)

    json.dump(cards, open(os.path.join(out, "cards.json"), "w"))
    files = ["cards.json"] + ["img/" + f for f in sorted(os.listdir(os.path.join(out, "img")))]
    print(json.dumps({"cards": len(cards), "images": sum(ok.values()), "images_failed": len(ok) - sum(ok.values()), "files": files}))


if __name__ == "__main__":
    main()
