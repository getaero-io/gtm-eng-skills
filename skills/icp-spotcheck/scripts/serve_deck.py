#!/usr/bin/env python3
"""Serve the ICP spot check deck and save every swipe on disk, optionally syncing to Deepline.

Use --local-only for an agent-readable reviews.json without Deepline calls. This file stays separate from the sync queue.

Usage:
  python3 serve_deck.py <deck-dir> [--port 8765] [--local-only | --save-play <workspace>/icp-swipe-save] [--reviewer "Name"]

--save-play is the published save Play as `deepline plays list` shows it (usually <workspace>/icp-swipe-save).

<deck-dir> is what build_deck.py produced (index.html, cards.json, img/). Open http://localhost:<port> in Chrome.

What it does:
  GET  /                  the deck (static files from <deck-dir>)
  GET  /api/swipes        reviews so far (reviews.json in local-only mode, swipes.json with sync)
  Use the returned write_base in place of /api for session-bound writes.
  POST /api/swipe         save one swipe; with sync, send good and bad fits to Deepline in batches
  DELETE /api/swipe/<id>  undo: forget the swipe locally and, with sync, remove its label in Deepline
  POST /api/interpret     only with sync, interpret voice input using Deepline ai_inference

It listens on 127.0.0.1 only, answers only requests addressed to localhost/127.0.0.1 on its port (so other
websites and DNS rebinding can't drive it), and runs the Deepline CLI with argument lists (never a shell).
"""
import argparse
import json
import os
import secrets
import subprocess
import sys
import threading
import time
from urllib.parse import unquote, urlsplit
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

LOCK = threading.Lock()
WAKE = threading.Event()  # set whenever there is something new to send
STATE = {"last_error": ""}
PRIVATE_FILES = ("reviews.json", "reviews.json.tmp", "swipes.json", "swipes.json.tmp", "pending_removes.json", "pending_removes.json.tmp")
MAX_BODY = 64 * 1024
INTERPRET_SCHEMA = {
    "type": "object",
    "properties": {
        "action": {"type": "string", "enum": ["fit", "not_fit", "unsure", "undo", "skip", "unclear"]},
        "reason": {"type": "string"},
    },
    "required": ["action", "reason"],
    "additionalProperties": False,
}
KEEP = ["verdict", "reason", "signal_key", "person_key", "person_name", "headline", "title", "company",
        "what_they_do", "business_type", "funding", "seniority", "company_size", "signal_type", "model_probability"]


def deepline(args, timeout=180):
    """Run the Deepline CLI and return parsed JSON (or raise)."""
    proc = subprocess.run(["deepline", *args, "--json"], capture_output=True, text=True, timeout=timeout)
    try:
        out = json.loads(proc.stdout)
    except json.JSONDecodeError:
        raise RuntimeError((proc.stderr or proc.stdout or "deepline failed").strip()[:300])
    if proc.returncode != 0 or out.get("ok") is False or out.get("status") == "failed":
        err = out.get("error") or {}
        raise RuntimeError((err.get("message") if isinstance(err, dict) else str(err)) or "deepline failed")
    return out


def load_json(path, default):
    if not os.path.exists(path):
        return default
    with open(path) as f:
        return json.load(f)


def write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(obj, f, indent=1)
    os.replace(tmp, path)


class LocalReviews:
    """One deck's reviews. Never enqueue these files for a future Deepline sync."""

    def __init__(self, deck_dir):
        self.path = os.path.join(deck_dir, "reviews.json")
        self.data = load_json(self.path, {})
        if not os.path.exists(self.path):
            write_json(self.path, self.data)

    def replace(self, reviews):
        write_json(self.path, reviews)
        self.data = reviews

    def put(self, sid, swipe):
        self.replace({**self.data, sid: swipe})

    def drop(self, sid):
        self.replace({k: v for k, v in self.data.items() if k != sid})


class Store:
    """Swipes by card id, plus person_keys whose label must be removed in Deepline (undo, or changed to unsure).

    Callers hold LOCK. Each swipe carries a `_rev` so a save that finishes after a newer swipe never marks it sent."""

    def __init__(self, deck_dir):
        self.path = os.path.join(deck_dir, "swipes.json")
        self.removes_path = os.path.join(deck_dir, "pending_removes.json")
        self.data = load_json(self.path, {})
        self.removes = set(load_json(self.removes_path, []))
        self.rev = max([v.get("_rev", 0) for v in self.data.values()] or [0])

    def commit(self, data, removes):
        # Publish a change to the worker only after both files are durable.
        write_json(self.path, data)
        try:
            write_json(self.removes_path, sorted(removes))
        except OSError:
            write_json(self.path, self.data)
            raise
        self.data, self.removes = data, removes

    def put(self, sid, swipe):
        rev = self.rev + 1
        updated = {**swipe, "saved_to_deepline": False, "_rev": rev}
        self.commit({**self.data, sid: updated}, self.removes - {swipe["person_key"]})
        self.rev = rev

    def drop(self, sid):
        data, removes = self.data.copy(), self.removes.copy()
        old = data.pop(sid, None)
        if old and old.get("person_key") and not any(v.get("person_key") == old["person_key"] for v in data.values()):
            removes.add(old["person_key"])
        self.commit(data, removes)


def saver(store, save_play, reviewer):
    """Background worker: every few seconds, send what is not yet in Deepline in one Play run.

    The pending set is rebuilt from the store each time, so retries always send the latest state: an undo or a newer
    swipe made while a save was failing is never overwritten by the stale one."""
    while True:
        WAKE.wait()
        time.sleep(3)
        WAKE.clear()
        with LOCK:
            pending = {sid: dict(v) for sid, v in store.data.items() if not v.get("saved_to_deepline")}
            removes = set(store.removes)
        latest = {}  # newest unsent swipe per person
        for v in sorted(pending.values(), key=lambda v: v.get("_rev", 0)):
            latest[v["person_key"]] = v
        swipes = []
        for pk, v in latest.items():
            if v.get("verdict") in ("fit", "not_fit"):
                swipes.append({k: v.get(k) for k in KEEP})
                removes.discard(pk)
            else:  # unsure is never a label: clear any earlier fit / not-fit for this person
                removes.add(pk)
        if not swipes and not removes:
            continue
        try:
            deepline(["run", save_play, "--input", json.dumps({"swipes": swipes, "remove": sorted(removes), "reviewer": reviewer})])
            with LOCK:
                data = store.data.copy()
                for sid, v in pending.items():
                    cur = data.get(sid)
                    if cur and cur.get("_rev") == v.get("_rev"):
                        data[sid] = {**cur, "saved_to_deepline": True}
                still_unsent = {v["person_key"] for v in data.values() if not v.get("saved_to_deepline")}
                store.commit(data, store.removes - (removes - still_unsent))
            STATE["last_error"] = ""
            print(f"saved {len(swipes)} label(s), removed {len(removes)}", flush=True)
        except Exception as e:  # everything stays pending locally; the next attempt rebuilds it from the store
            STATE["last_error"] = str(e)
            print("save failed:", e, file=sys.stderr, flush=True)
            time.sleep(20)  # back off before retrying
            WAKE.set()


def make_handler(deck_dir, store, port):
    local_only = isinstance(store, LocalReviews)
    # A stale tab must not be able to send its local reviews to a sync server
    # that later reuses this port. Older servers also reject these scoped URLs.
    write_base = "/api/sessions/" + secrets.token_urlsafe(18)
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=deck_dir, **kw)

        def log_message(self, fmt, *args):
            pass

        def guess_type(self, path):
            t = super().guess_type(path)
            return t + "; charset=utf-8" if t in ("text/html", "application/json", "text/css", "text/javascript") else t

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def send_json(self, code, obj):
            body = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def trusted(self):
            """Only answer requests addressed to this server. Blocks DNS rebinding (Host) and cross-site
            requests from other pages open in the browser (Origin, and JSON-only bodies need a CORS preflight)."""
            if self.headers.get("Host") not in allowed_hosts:
                self.send_json(403, {"error": "forbidden host"})
                return False
            origin = self.headers.get("Origin")
            if origin and urlsplit(origin).netloc not in allowed_hosts:
                self.send_json(403, {"error": "forbidden origin"})
                return False
            return True

        def body(self):
            if (self.headers.get("Content-Type") or "").split(";")[0].strip().lower() != "application/json":
                raise ValueError("Content-Type must be application/json")
            n = int(self.headers.get("Content-Length") or 0)
            if n < 0 or n > MAX_BODY:
                raise ValueError("bad request size")
            return json.loads(self.rfile.read(n) or b"{}")

        def do_GET(self):
            if not self.trusted():
                return
            path = unquote(urlsplit(self.path).path)
            if path == write_base + "/cards":
                self.path = "/cards.json"
                return super().do_GET()
            if path == "/api/swipes":
                with LOCK:
                    return self.send_json(200, {
                        "swipes": store.data, "local_only": local_only,
                        "write_base": write_base, "last_error": STATE["last_error"],
                    })
            if path.startswith("/api/") or os.path.basename(path) in PRIVATE_FILES:
                return self.send_json(404, {"error": "not found"})
            return super().do_GET()

        def do_HEAD(self):
            if self.trusted():
                path = unquote(urlsplit(self.path).path)
                if path.startswith("/api/") or os.path.basename(path) in PRIVATE_FILES:
                    return self.send_json(404, {"error": "not found"})
                super().do_HEAD()

        def write_route(self):
            if self.path.startswith(write_base + "/"):
                return "/api" + self.path[len(write_base):]
            # Preserve direct API callers and existing sync decks. Other
            # sessions' prefixes never match the legacy endpoints.
            return self.path

        def do_POST(self):
            if not self.trusted():
                return
            try:
                data = self.body()
            except Exception as e:
                return self.send_json(400, {"error": str(e)})
            route = self.write_route()
            if route == "/api/swipe":
                sid = "" if data.get("id") is None else str(data["id"])
                verdict = data.get("verdict")
                if not sid or not data.get("person_key") or verdict not in ("fit", "not_fit", "unsure"):
                    return self.send_json(400, {"error": "id, person_key and verdict are required"})
                try:
                    with LOCK:
                        store.put(sid, data)
                except OSError:
                    return self.send_json(500, {"error": "Could not write reviews to disk"})
                if not local_only:
                    WAKE.set()
                return self.send_json(200, {"ok": True, "last_error": STATE["last_error"]})
            if route == "/api/interpret" and not local_only:
                prompt = str(data.get("prompt") or "")[:6000]
                if not prompt:
                    return self.send_json(400, {"error": "prompt is required"})
                try:
                    out = deepline(["tools", "execute", "ai_inference", "--input", json.dumps({
                        "messages": [{"role": "user", "content": prompt}],  # ai_inference rejects a system message
                        "jsonSchema": INTERPRET_SCHEMA, "maxOutputTokens": 300})], timeout=30)
                    return self.send_json(200, out["toolResponse"]["rawV2"]["extracted_json"])
                except Exception as e:
                    return self.send_json(502, {"error": str(e), "code": "interpret_failed"})
            return self.send_json(404, {"error": "not found"})

        def do_DELETE(self):
            if not self.trusted():
                return
            route = self.write_route()
            if not route.startswith("/api/swipe/"):
                return self.send_json(404, {"error": "not found"})
            sid = unquote(route[len("/api/swipe/"):])
            try:
                with LOCK:
                    store.drop(sid)
            except OSError:
                return self.send_json(500, {"error": "Could not write reviews to disk"})
            if not local_only:
                WAKE.set()
            return self.send_json(200, {"ok": True})

    return Handler


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("deck_dir")
    ap.add_argument("--port", type=int, default=8765)
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--local-only", action="store_true", help="Save reviews.json on disk without calling Deepline")
    mode.add_argument("--save-play", default="icp-swipe-save")
    ap.add_argument("--reviewer", default=os.environ.get("USER", "reviewer"))
    a = ap.parse_args()
    deck = os.path.abspath(a.deck_dir)
    if not os.path.exists(os.path.join(deck, "index.html")):
        raise SystemExit(f"No index.html in {deck}. Run build_deck.py first.")
    store = LocalReviews(deck) if a.local_only else Store(deck)
    server = ThreadingHTTPServer(("127.0.0.1", a.port), make_handler(deck, store, a.port))
    if not a.local_only:
        if store.removes or any(not v.get("saved_to_deepline") for v in store.data.values()):
            WAKE.set()  # anything a previous session couldn't send goes again now
        threading.Thread(target=saver, args=(store, a.save_play, a.reviewer), daemon=True).start()
    print(f"ICP spot check: http://127.0.0.1:{a.port} (Ctrl+C to stop)", flush=True)
    print(f"Reviews: {store.path}", flush=True)
    print("Local only" if a.local_only else f"Syncing to Deepline with {a.save_play}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
