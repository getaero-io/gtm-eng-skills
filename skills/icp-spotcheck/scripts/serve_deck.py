#!/usr/bin/env python3
"""Serve the ICP spot check deck locally and save every swipe to Deepline as it happens.

For agents that can't publish Claude artifacts (Codex) and for anyone who wants swipes in Deepline instantly.

Usage:
  python3 serve_deck.py <deck-dir> [--port 8765] [--save-play <workspace>/icp-swipe-save] [--reviewer "Name"]

--save-play is the published save Play as `deepline plays list` shows it (usually <workspace>/icp-swipe-save).

<deck-dir> is what build_deck.py produced (index.html, cards.json, img/). Open http://localhost:<port> in Chrome.

What it does:
  GET  /                  the deck (static files from <deck-dir>)
  GET  /api/swipes        swipes saved so far (kept in <deck-dir>/swipes.json, so the deck resumes where it left off)
  POST /api/swipe         save one swipe; good and bad fits are sent to Deepline through the save Play (batched every few seconds)
  DELETE /api/swipe/<id>  undo: forget the swipe locally and remove its label in Deepline
  POST /api/interpret     read what the reviewer said (good fit / bad fit / unsure / undo / skip) with Deepline's ai_inference tool

It listens on 127.0.0.1 only, answers only requests addressed to localhost/127.0.0.1 on its port (so other
websites and DNS rebinding can't drive it), and runs the Deepline CLI with argument lists (never a shell).
"""
import argparse
import json
import os
import subprocess
import sys
import threading
import time
from urllib.parse import unquote, urlsplit
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

LOCK = threading.Lock()
WAKE = threading.Event()  # set whenever there is something new to send
STATE = {"last_error": ""}
PRIVATE_FILES = ("swipes.json", "swipes.json.tmp", "pending_removes.json", "pending_removes.json.tmp")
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
    return json.load(open(path)) if os.path.exists(path) else default


def write_json(path, obj):
    tmp = path + ".tmp"
    json.dump(obj, open(tmp, "w"), indent=1)
    os.replace(tmp, path)


class Store:
    """Swipes by card id, plus person_keys whose label must be removed in Deepline (undo, or changed to unsure).

    Callers hold LOCK. Each swipe carries a `_rev` so a save that finishes after a newer swipe never marks it sent."""

    def __init__(self, deck_dir):
        self.path = os.path.join(deck_dir, "swipes.json")
        self.removes_path = os.path.join(deck_dir, "pending_removes.json")
        self.data = load_json(self.path, {})
        self.removes = set(load_json(self.removes_path, []))
        self.rev = max([v.get("_rev", 0) for v in self.data.values()] or [0])

    def write(self):
        write_json(self.path, self.data)
        write_json(self.removes_path, sorted(self.removes))

    def put(self, sid, swipe):
        self.rev += 1
        self.data[sid] = {**swipe, "saved_to_deepline": False, "_rev": self.rev}
        self.removes.discard(swipe["person_key"])
        self.write()

    def drop(self, sid):
        old = self.data.pop(sid, None)
        if old and old.get("person_key") and not any(v.get("person_key") == old["person_key"] for v in self.data.values()):
            self.removes.add(old["person_key"])
        self.write()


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
                for sid, v in pending.items():
                    cur = store.data.get(sid)
                    if cur and cur.get("_rev") == v.get("_rev"):
                        cur["saved_to_deepline"] = True
                still_unsent = {v["person_key"] for v in store.data.values() if not v.get("saved_to_deepline")}
                store.removes -= removes - still_unsent
                store.write()
            STATE["last_error"] = ""
            print(f"saved {len(swipes)} label(s), removed {len(removes)}", flush=True)
        except Exception as e:  # everything stays pending locally; the next attempt rebuilds it from the store
            STATE["last_error"] = str(e)
            print("save failed:", e, file=sys.stderr, flush=True)
            time.sleep(20)  # back off before retrying
            WAKE.set()


def make_handler(deck_dir, store, port):
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=deck_dir, **kw)

        def log_message(self, fmt, *args):
            pass

        def guess_type(self, path):
            t = super().guess_type(path)
            return t + "; charset=utf-8" if t in ("text/html", "application/json", "text/css", "text/javascript") else t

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
            if path == "/api/swipes":
                with LOCK:
                    return self.send_json(200, {"swipes": store.data, "last_error": STATE["last_error"]})
            if path.startswith("/api/") or os.path.basename(path) in PRIVATE_FILES:
                return self.send_json(404, {"error": "not found"})
            return super().do_GET()

        def do_HEAD(self):
            if self.trusted():
                path = unquote(urlsplit(self.path).path)
                if path.startswith("/api/") or os.path.basename(path) in PRIVATE_FILES:
                    return self.send_json(404, {"error": "not found"})
                super().do_HEAD()

        def do_POST(self):
            if not self.trusted():
                return
            try:
                data = self.body()
            except Exception as e:
                return self.send_json(400, {"error": str(e)})
            if self.path == "/api/swipe":
                sid, verdict = str(data.get("id") or ""), data.get("verdict")
                if not sid or not data.get("person_key") or verdict not in ("fit", "not_fit", "unsure"):
                    return self.send_json(400, {"error": "id, person_key and verdict are required"})
                with LOCK:
                    store.put(sid, data)
                WAKE.set()
                return self.send_json(200, {"ok": True, "last_error": STATE["last_error"]})
            if self.path == "/api/interpret":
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
            if not self.path.startswith("/api/swipe/"):
                return self.send_json(404, {"error": "not found"})
            sid = unquote(self.path[len("/api/swipe/"):])
            with LOCK:
                store.drop(sid)
            WAKE.set()
            return self.send_json(200, {"ok": True})

    return Handler


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("deck_dir")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--save-play", default="icp-swipe-save")
    ap.add_argument("--reviewer", default=os.environ.get("USER", "reviewer"))
    a = ap.parse_args()
    deck = os.path.abspath(a.deck_dir)
    if not os.path.exists(os.path.join(deck, "index.html")):
        raise SystemExit(f"No index.html in {deck}. Run build_deck.py first.")
    store = Store(deck)
    if store.removes or any(not v.get("saved_to_deepline") for v in store.data.values()):
        WAKE.set()  # anything a previous session couldn't send goes again now
    threading.Thread(target=saver, args=(store, a.save_play, a.reviewer), daemon=True).start()
    server = ThreadingHTTPServer(("127.0.0.1", a.port), make_handler(deck, store, a.port))
    print(f"ICP spot check: http://localhost:{a.port}  (saving to Deepline with {a.save_play}; Ctrl+C to stop)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
