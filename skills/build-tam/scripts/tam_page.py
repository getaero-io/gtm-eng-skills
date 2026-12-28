#!/usr/bin/env python3
"""Run the TAM page without Claude artifacts: inline in a Codex chat, or as a local page for any agent with a shell.

The page is the same templates/tam-page/index.html. This script serves it on 127.0.0.1 and stands in for the
artifact's database and chat connection with plain JSON files, so the agent and the page share one folder.

Usage (RUN is a working folder outside any skills folder):
  python3 -I tam_page.py inline RUN [--out-dir DIR]              build the next inline view for a Codex reply
  python3 -I tam_page.py action RUN [FILE]                       check a click's follow-up (stdin without FILE)
  python3 -I tam_page.py serve RUN --agent Codex [--port 8770]   serve the page (keep it running in the background)
  python3 -I tam_page.py set   RUN tam/current FILE.json         replace a document
  python3 -I tam_page.py merge RUN tam/current FILE.json         merge fields into a document (null clears a field)
  python3 -I tam_page.py set-many RUN examples FILE.json         write {"id": {...}, ...} into a collection
  python3 -I tam_page.py get   RUN tam/current                   print a document
  python3 -I tam_page.py list  RUN swipes                        print a collection as {"id": {...}}
  python3 -I tam_page.py clear RUN examples                      delete every document in a collection
  python3 -I tam_page.py wait  RUN [--timeout 540]               block until the user clicks something, then print it
  python3 -I tam_page.py done  RUN REQUEST_ID [REQUEST_ID ...]   mark requests handled (the page clears its reminder)

FILE.json can be "-" to read stdin. `wait` prints {"requests": [...], "timed_out": bool}, oldest first; a request is
returned again until `done` marks it, so a crash never loses a click. `action` prints {"ok": true, "do": ..., "budget":
..., "request": ...}, or {"ok": false, "code": ..., "error": ...} with exit code 1 and nothing changed. Only `serve` needs the network (loopback);
every other command just reads and writes files.
"""
import argparse
import hashlib
import json
import os
import re
import secrets
import sys
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(HERE, "..", "templates", "tam-page", "index.html")
BRIDGE = os.path.join(HERE, "..", "templates", "tam-page", "local-bridge.js")
COLLECTIONS = ("tam", "examples", "swipes", "starter", "requests")
PAGE_WRITES = ("swipes", "requests")  # the same split as the artifact's db rules: only the agent writes the rest
ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$")
MAX_BODY = 512 * 1024
LISTEN_FRESH = 4  # seconds since `wait` last checked in
PICKED_UP_FRESH = 600  # seconds an agent may work on a click before the page reminds the user again


class PageError(Exception):
    pass


def split_path(path):
    parts = path.split("/")
    if len(parts) != 2 or parts[0] not in COLLECTIONS or not ID.match(parts[1]):
        raise PageError(f"Not a document path: {path!r}. Use <{'|'.join(COLLECTIONS)}>/<id>.")
    return parts


class Store:
    """One JSON file per document under RUN/page-data/<collection>/<id>.json."""

    def __init__(self, run):
        self.run = os.path.abspath(run)
        self.root = os.path.join(self.run, "page-data")
        for c in COLLECTIONS:
            os.makedirs(os.path.join(self.root, c), exist_ok=True)

    def file(self, path):
        c, i = split_path(path)
        return os.path.join(self.root, c, i + ".json")

    def get(self, path):
        try:
            with open(self.file(path), encoding="utf-8") as f:
                return json.load(f)
        except FileNotFoundError:
            return None

    def set(self, path, doc):
        if not isinstance(doc, dict):
            raise PageError(f"{path}: a document must be a JSON object")
        dest = self.file(path)
        fd, tmp = tempfile.mkstemp(dir=self.root, suffix=".tmp")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False)
        os.replace(tmp, dest)

    def merge(self, path, patch):
        if not isinstance(patch, dict):
            raise PageError(f"{path}: a merge must be a JSON object")
        with self.lock():
            self.set(path, deep_merge(self.get(path) or {}, patch))

    def delete(self, path):
        try:
            os.remove(self.file(path))
        except FileNotFoundError:
            pass

    def list(self, collection):
        if collection not in COLLECTIONS:
            raise PageError(f"Unknown collection {collection!r}. Use one of {', '.join(COLLECTIONS)}.")
        out = {}
        folder = os.path.join(self.root, collection)
        for name in sorted(os.listdir(folder)):
            if name.endswith(".json"):
                doc = self.get(f"{collection}/{name[:-5]}")
                if doc is not None:
                    out[name[:-5]] = doc
        return out

    def version(self, collection):
        """Changes whenever any document in the collection does."""
        h = hashlib.sha1()
        with os.scandir(os.path.join(self.root, collection)) as it:
            for e in sorted(it, key=lambda e: e.name):
                try:
                    s = e.stat()
                except FileNotFoundError:
                    continue
                h.update(f"{e.name}:{s.st_mtime_ns}:{s.st_size}:{s.st_ino};".encode())
        return h.hexdigest()[:16]

    # Requests from the page. requests/latest is a copy the artifact version relies on; r-* is the full history.
    def pending(self):
        return [dict(d, id=i) for i, d in self.list("requests").items() if i.startswith("r-") and not d.get("handled_at")]

    def unseen(self):
        """Clicks no agent has picked up, or picked up long ago without finishing (its turn probably died)."""
        old = time.time() - PICKED_UP_FRESH
        return [d for d in self.pending() if d.get("picked_up", 0) < old]

    def lock(self):
        return DirLock(os.path.join(self.root, ".lock"))

    def beat(self, on):
        path = os.path.join(self.root, ".listening")
        if on:
            with open(path, "w") as f:
                f.write(str(time.time()))
        elif os.path.exists(path):
            os.remove(path)

    def listening(self):
        try:
            return time.time() - os.stat(os.path.join(self.root, ".listening")).st_mtime < LISTEN_FRESH
        except FileNotFoundError:
            return False


class DirLock:
    """Merges from parallel jobs must not drop each other's fields. mkdir is atomic on every OS."""

    def __init__(self, path):
        self.path = path

    def __enter__(self):
        end = time.time() + 10
        while True:
            try:
                os.mkdir(self.path)
                return self
            except FileExistsError:
                try:
                    stale = time.time() - os.stat(self.path).st_mtime > 10
                except FileNotFoundError:
                    continue
                if stale or time.time() > end:  # its owner died: a merge takes milliseconds
                    try:
                        os.rmdir(self.path)
                    except FileNotFoundError:
                        pass
                time.sleep(0.02)

    def __exit__(self, *a):
        try:
            os.rmdir(self.path)
        except FileNotFoundError:
            pass


def deep_merge(old, new):
    out = dict(old)
    for k, v in new.items():
        out[k] = deep_merge(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def render(agent, run, token):
    """The artifact template with the local bridge in front of its script and the agent's own name in its copy."""
    with open(TEMPLATE, encoding="utf-8") as f:
        html = f.read()
    html = re.sub(r"\bClaude\b", lambda m: agent, html)
    with open(BRIDGE, encoding="utf-8") as f:
        bridge = f.read()
    config = json.dumps({"agent": agent, "run": run, "base": "/api/" + token}).replace("<", "\\u003c")
    tag = f"<script>window.TAM_LOCAL = {config};\n{bridge}</script>\n"
    if html.count("\n<script>\n") != 1:
        raise PageError("The page template changed: expected exactly one <script> block.")
    return html.replace("\n<script>\n", "\n" + tag + "<script>\n", 1)


def inline_module():
    if HERE not in sys.path:  # python3 -I leaves the script's folder out
        sys.path.insert(0, HERE)
    sys.dont_write_bytecode = True
    import tam_inline
    return tam_inline


def make_handler(store, html, token, port):
    hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    base = "/api/" + token + "/"

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def reply(self, code, body, kind="application/json"):
            data = body.encode() if isinstance(body, str) else json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", kind + "; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Frame-Options", "SAMEORIGIN")
            self.end_headers()
            self.wfile.write(data)

        def trusted(self):
            """Only answer this page: blocks DNS rebinding (Host) and other sites open in the browser (Origin)."""
            origin = self.headers.get("Origin")
            if self.headers.get("Host") not in hosts or (origin and urlsplit(origin).netloc not in hosts):
                self.reply(403, {"error": "forbidden"})
                return False
            return True

        def route(self):
            path = unquote(urlsplit(self.path).path)
            return path[len(base):] if path.startswith(base) else None

        def do_GET(self):
            if not self.trusted():
                return
            if urlsplit(self.path).path == "/":
                return self.reply(200, html, "text/html")
            r = self.route()
            if r == "status":
                return self.reply(200, {
                    "versions": {c: store.version(c) for c in COLLECTIONS if c != "requests"},
                    "pending": len(store.unseen()), "listening": store.listening()})
            if r in COLLECTIONS and r != "requests":
                return self.reply(200, {"version": store.version(r), "docs": store.list(r)})
            self.reply(404, {"error": "not found"})

        def write(self, change):
            if not self.trusted():
                return
            r = self.route()
            try:
                if r is None or split_path(r)[0] not in PAGE_WRITES:
                    return self.reply(404, {"error": "not found"})
                change(r)
            except (PageError, ValueError) as e:
                return self.reply(400, {"error": str(e)})
            except OSError as e:
                return self.reply(500, {"error": f"couldn't write to disk: {e.strerror}"})
            self.reply(200, {"ok": True})

        def do_PUT(self):
            def change(r):
                if (self.headers.get("Content-Type") or "").split(";")[0].strip().lower() != "application/json":
                    raise PageError("Content-Type must be application/json")
                n = int(self.headers.get("Content-Length") or 0)
                if not 0 < n <= MAX_BODY:
                    raise PageError("bad request size")
                store.set(r, json.loads(self.rfile.read(n)))
            self.write(change)

        def do_DELETE(self):
            self.write(store.delete)

    return Handler


def serve(store, agent, port):
    token = secrets.token_urlsafe(18)
    html = render(agent, store.run, token)
    try:
        server = ThreadingHTTPServer(("127.0.0.1", port), make_handler(store, html, token, port))
    except OSError as e:
        raise PageError(f"Can't open port {port} ({e.strerror}). Pass a free --port.")
    print(f"TAM page: http://127.0.0.1:{port}", flush=True)
    print(f"Page data: {store.root}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


def wait(store, timeout):
    end = time.monotonic() + timeout
    try:
        while True:
            store.beat(True)
            found = store.pending()
            if found:
                for d in found:
                    store.merge("requests/" + d["id"], {"picked_up": time.time()})
                return {"requests": found, "timed_out": False}
            if time.monotonic() >= end:
                return {"requests": [], "timed_out": True}
            time.sleep(0.5)
    finally:
        store.beat(False)


def read_text(path):
    try:
        if path == "-":
            return sys.stdin.read()
        with open(path, encoding="utf-8") as f:
            return f.read()
    except (OSError, ValueError) as e:
        raise PageError(f"Can't read {path}: {e}")


def read_json(path):
    try:
        if path == "-":
            return json.load(sys.stdin)
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError) as e:
        raise PageError(f"Can't read {path}: {e}")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    def add(name, *args):
        p = sub.add_parser(name)
        p.add_argument("run")
        for a in args:
            p.add_argument(a)
        return p

    p = add("serve")
    p.add_argument("--agent", required=True, help="your name as the page should show it, e.g. Codex or Cursor")
    p.add_argument("--port", type=int, default=8770)
    p = add("inline")
    p.add_argument("--agent", default="Codex")
    p.add_argument("--out-dir", help="a folder the chat can read, e.g. this thread's visualization folder")
    p = add("action")
    p.add_argument("file", nargs="?", default="-")
    p.add_argument("--agent", default="Codex")
    add("set", "path", "file")
    add("merge", "path", "file")
    add("set-many", "collection", "file")
    add("get", "path")
    add("list", "collection")
    add("clear", "collection")
    add("wait").add_argument("--timeout", type=float, default=540)
    add("done").add_argument("ids", nargs="+")
    a = ap.parse_args(argv)

    if re.search(r"[/\\]skills([/\\]|$)", os.path.abspath(a.run)):
        raise PageError("Keep run files outside skills folders: a skill update can wipe them.")
    if a.cmd != "serve" and not os.path.isdir(os.path.join(a.run, "page-data")):
        if a.cmd not in ("set", "merge", "set-many"):
            raise PageError(f"No page data in {os.path.abspath(a.run)}. Check the folder, or start with `serve`.")
    store = Store(a.run)
    out = {"ok": True}
    if a.cmd == "serve":
        return serve(store, a.agent, a.port)
    if a.cmd in ("inline", "action"):
        inline = inline_module()
        try:
            if a.cmd == "inline":
                out = inline.build(store, a.agent, a.out_dir)
            else:
                out = inline.check(store, read_text(a.file), a.agent)
        except inline.InlineError as e:
            print(json.dumps({"ok": False, "code": e.code, "error": str(e)}, ensure_ascii=False))
            raise SystemExit(1)
    elif a.cmd == "set":
        doc = read_json(a.file)
        with store.lock():
            store.set(a.path, doc)
    elif a.cmd == "merge":
        store.merge(a.path, read_json(a.file))
    elif a.cmd == "set-many":
        docs = read_json(a.file)
        if not isinstance(docs, dict):
            raise PageError('set-many needs {"id": {...}, ...}')
        for i, d in docs.items():  # check everything before writing anything
            split_path(f"{a.collection}/{i}")
            if not isinstance(d, dict):
                raise PageError(f"{a.collection}/{i}: a document must be a JSON object")
        for i, d in docs.items():
            store.set(f"{a.collection}/{i}", d)
        out["written"] = len(docs)
    elif a.cmd == "get":
        out = store.get(a.path)
    elif a.cmd == "list":
        out = store.list(a.collection)
    elif a.cmd == "clear":
        for i in store.list(a.collection):
            store.delete(f"{a.collection}/{i}")
    elif a.cmd == "wait":
        out = wait(store, a.timeout)
    elif a.cmd == "done":
        missing = [i for i in a.ids if store.get("requests/" + i) is None]
        if missing:
            raise PageError("No such request: " + ", ".join(missing))
        for i in a.ids:
            store.merge("requests/" + i, {"handled_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
        out["still_pending"] = len(store.pending())
    print(json.dumps(out, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except PageError as e:
        raise SystemExit(f"tam_page: {e}")
