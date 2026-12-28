// Stands in for the artifact runtime when scripts/tam_page.py serves this page (Codex, Cursor, others).
// Same calls as window.claude.use("db" | "room" | "downloads"), backed by JSON files on this machine.
// A local page can't start a turn in the agent's chat. If the agent is waiting on the page it picks clicks up
// itself; otherwise the bar at the top tells the user what to say.
(() => {
  const { agent, run, base } = window.TAM_LOCAL;
  const docs = {},
    versions = {},
    watchers = {}; // by collection
  let writes = 0,
    edits = 0,
    listening = false,
    pending = 0,
    online = true,
    sentAt = 0;
  const copy = (x) => JSON.parse(JSON.stringify(x));

  async function call(method, path, body) {
    let r;
    try {
      r = await fetch(base + '/' + path, {
        method,
        cache: 'no-store',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body && JSON.stringify(body),
      });
    } catch (e) {
      throw new Error('the page server is not running');
    }
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(out.error || 'HTTP ' + r.status);
    return out;
  }
  async function write(method, path, body) {
    writes++;
    edits++;
    try {
      await call(method, path, body);
    } finally {
      writes--;
    }
  }

  function publish(c) {
    (watchers[c] || []).forEach((f) => {
      try {
        f();
      } catch (e) {
        console.error(e);
      }
    });
  }
  async function load(c) {
    const before = edits;
    const got = await call('GET', c);
    if (writes || edits !== before) return; // the user just changed something: don't repaint older data over it
    versions[c] = got.version;
    docs[c] = got.docs;
    publish(c);
  }
  async function poll() {
    try {
      const s = await call('GET', 'status');
      online = true;
      listening = s.listening;
      pending = s.pending;
      if (!writes)
        for (const c of Object.keys(watchers))
          if (s.versions[c] !== versions[c]) await load(c);
    } catch (e) {
      online = false;
    }
    paint();
    setTimeout(poll, 700);
  }
  function watch(c, fn) {
    (watchers[c] = watchers[c] || []).push(fn);
    if (docs[c]) fn();
  }

  const db = {
    doc(path) {
      const [c, id] = path.split('/');
      return {
        set: (v) => write('PUT', c + '/' + encodeURIComponent(id), copy(v)),
        delete: () => write('DELETE', c + '/' + encodeURIComponent(id)),
        onSnapshot: (fn) =>
          watch(c, () => {
            const v = docs[c][id];
            fn({ exists: !!v, data: () => v && copy(v) });
          }),
      };
    },
    collection: (c) => ({
      onSnapshot: (fn) =>
        watch(c, () =>
          fn({
            docs: Object.keys(docs[c]).map((id) => ({
              id,
              data: () => copy(docs[c][id]),
            })),
          }),
        ),
    }),
  };
  // The request itself is saved through db; `local` tells the page not to look for a chat to message.
  const room = {
    local: true,
    canSendToClaudeSession: async () => 'available',
    sent() {
      sentAt = Date.now();
    },
    listening: () => listening,
  };
  const downloads = {
    async save({ filename, data }) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv' }));
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    },
  };
  window.claude = {
    use: async (name) => ({ db, room, downloads })[name] ?? null,
  };

  // ---------- The "tell your agent" bar ----------
  const phrase = 'Check my TAM page (' + run + ')';
  const bar = document.createElement('div');
  bar.id = 'localBar';
  bar.setAttribute('role', 'status');
  bar.hidden = true;
  bar.style.cssText =
    'position:sticky;top:8px;z-index:20;margin:0 auto 12px;max-width:852px;border-radius:12px;box-sizing:border-box;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;justify-content:center;padding:10px 16px;background:#1f2430;color:#fff;font:500 14px/1.4 inherit';
  bar.style.display = 'none';
  const text = document.createElement('span');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Copy message';
  button.style.cssText =
    'min-height:32px;padding:0 12px;border:0;border-radius:8px;background:#fff;color:#1f2430;font:600 13px/1 inherit;cursor:pointer';
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(phrase);
      button.textContent = 'Copied. Paste it in ' + agent;
    } catch (e) {
      text.textContent = 'Tell ' + agent + ': ' + phrase;
      button.hidden = true;
    }
    setTimeout(() => {
      button.textContent = 'Copy message';
    }, 4000);
  };
  bar.append(text, button);
  document.body.prepend(bar);
  function paint() {
    // A waiting agent picks a click up within a second and then works on it, so give it time before nagging.
    const nag =
      online && pending > 0 && !listening && Date.now() - sentAt > 3000;
    const show = !online || nag;
    const next = !online
      ? 'This page lost its connection. Ask ' + agent + ' to restart it.'
      : (pending === 1 ? '1 change is' : pending + ' changes are') +
        ' saved here and waiting. This page can’t message ' +
        agent +
        ', so tell it in chat: “Check my TAM page”.';
    if (show && text.textContent !== next) text.textContent = next;
    button.hidden = !online;
    bar.hidden = !show;
    bar.style.display = show ? 'flex' : 'none';
  }
  poll();
})();
