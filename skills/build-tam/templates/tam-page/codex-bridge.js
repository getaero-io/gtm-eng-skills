// Stands in for the artifact runtime when scripts/tam_page.py builds this page as an inline Codex view.
// Same calls as window.claude.use("db" | "room"), backed by the snapshot baked into the file. A click sends a
// follow-up to the same chat through the documented window.openai.sendFollowUpMessage. It normally goes straight
// through; a host may ask the user first. The page never hears back, so a request can always be sent again.
(() => {
  const { config, data } = JSON.parse(
    document.getElementById('build-tam-snapshot').textContent,
  );
  const root = document.getElementById('build-tam-page');
  const MAX_STATE = 15000; // Codex keeps under 16 KiB of view state
  const MAX_PROMPT = 60000;
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const watchers = [];
  let swipes = copy(data.swipes || {});
  let sentBefore = [];
  let pending = null; // {id, request, prompt, title, label, mode: "sent" | "copy", undo}
  let unsaved = false;
  let lastY = 0;

  // ---------- Swipes: only the difference from the snapshot travels or is remembered ----------
  function changedSwipes() {
    const out = {};
    const was = data.swipes || {};
    new Set([...Object.keys(was), ...Object.keys(swipes)]).forEach((id) => {
      if (JSON.stringify(was[id]) !== JSON.stringify(swipes[id]))
        out[id] = swipes[id] || null;
    });
    return out;
  }
  function remember() {
    if (!window.openai || typeof window.openai.setWidgetState !== 'function')
      return;
    const changed = changedSwipes();
    const state = {
      modelContent: { run: config.run, rated: Object.keys(swipes).length },
      privateContent: {
        run: config.run,
        rev: config.rev,
        swipes: changed,
        sent: sentBefore,
      },
    };
    unsaved =
      new TextEncoder().encode(JSON.stringify(state)).length > MAX_STATE;
    if (unsaved) return;
    try {
      Promise.resolve(window.openai.setWidgetState(state)).catch(() => {});
    } catch (e) {}
  }
  function recall(state) {
    const p = state && state.privateContent;
    if (!p || p.run !== config.run || p.rev !== config.rev) return false;
    const next = copy(data.swipes || {});
    Object.entries(p.swipes || {}).forEach(([id, rec]) => {
      if (rec) next[id] = rec;
      else delete next[id];
    });
    sentBefore = Array.isArray(p.sent) ? p.sent.slice(-20) : [];
    const same = JSON.stringify(next) === JSON.stringify(swipes);
    swipes = next;
    return !same;
  }
  recall(window.openai && window.openai.widgetState);
  window.addEventListener('openai:set_globals', (e) => {
    const g = e.detail && e.detail.globals;
    if (g && g.widgetState && recall(g.widgetState))
      watchers.forEach((f) => f());
    theme();
  });

  // ---------- Theme: follow the host's own background, whatever the system setting is ----------
  function theme() {
    const probe = document.createElement('i');
    probe.style.cssText =
      'position:absolute;visibility:hidden;background:var(--background, transparent)';
    root.append(probe);
    const c = document.createElement('canvas').getContext('2d');
    c.fillStyle = getComputedStyle(probe).backgroundColor;
    probe.remove();
    c.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
    if (a > 200)
      root.dataset.theme =
        0.299 * r + 0.587 * g + 0.114 * b < 128 ? 'dark' : 'light';
    else delete root.dataset.theme;
  }
  theme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () =>
    setTimeout(theme, 50),
  );

  // ---------- The artifact calls the page uses ----------
  const COLLECTIONS = {
    tam: () => data.tam,
    examples: () => data.examples,
    starter: () => data.starter,
    swipes: () => swipes,
  };
  const db = {
    doc(path) {
      const [c, id] = path.split('/');
      return {
        async set(v) {
          if (c !== 'swipes') return;
          swipes[id] = copy(v);
          remember();
        },
        async delete() {
          if (c !== 'swipes') return;
          delete swipes[id];
          remember();
        },
        onSnapshot(fn) {
          const v = COLLECTIONS[c]()[id];
          fn({ exists: !!v, data: () => copy(v) });
        },
      };
    },
    collection: (c) => ({
      onSnapshot(fn) {
        const run = () => {
          const docs = COLLECTIONS[c]();
          fn({
            docs: Object.keys(docs).map((id) => ({
              id,
              data: () => copy(docs[id]),
            })),
          });
        };
        if (c === 'swipes') watchers.push(run);
        run();
      },
    }),
  };
  window.claude = { use: async (name) => ({ db })[name] ?? null };

  // ---------- Sending ----------
  const canSend = () =>
    !!window.openai && typeof window.openai.sendFollowUpMessage === 'function';
  function newId() {
    const b = crypto.getRandomValues(new Uint8Array(6));
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  }
  function labelOf(request, d) {
    const n = (x) => Number(x).toLocaleString('en-US');
    switch (request) {
      case 'tam_update_filters':
        return (d.changes && d.changes[0]) || 'Update filters';
      case 'tam_add_filter':
        return 'Add a filter: ' + d.description;
      case 'tam_change_filters':
        return 'Change the filters';
      case 'tam_looks_right':
        return d.rough
          ? 'Refine the number first'
          : 'The TAM looks right. Show me example accounts';
      case 'tam_confirm_category':
        return 'Exclude ' + d.category_label;
      case 'tam_flag_decision':
        return d.category_decision === 'exclude_all'
          ? 'Exclude all ' + d.category_label
          : 'Exclude ' + d.name;
      case 'tam_exclude_similar':
        return 'Exclude companies like ' + d.name;
      case 'tam_sample_feedback':
        return 'Send my sample ratings';
      case 'tam_correct_assumption':
        return 'Fix an assumption: ' + d.text;
      case 'tam_examples_reviewed':
        return (
          'Send my review: ' +
          d.counts.fit +
          ' fit, ' +
          d.counts.not_fit +
          ' not a fit, ' +
          d.counts.unsure +
          ' not sure'
        );
      case 'tam_pull_starter':
        return 'Pull ' + n(d.rows) + ' accounts';
      case 'tam_enrich_starter':
        return 'Enrich ' + n(d.rows) + ' rows';
      case 'tam_build_workflow':
        return 'Draft a workflow: ' + d.description;
      case 'tam_run_workflow':
        return 'Run the workflow';
      case 'tam_setup_inbound':
        return 'Set up the inbound check';
      case 'tam_pause_inbound':
        return 'Pause the inbound check';
      case 'tam_set_budget':
        return 'Ask me to approve: ' + d.reason;
      case 'tam_budget_declined':
        return 'Not now: ' + d.reason;
    }
    return 'Update my TAM';
  }
  function deliver() {
    if (!canSend()) {
      pending.mode = 'copy';
      return;
    }
    pending.mode = 'sent';
    const mine = pending;
    const failed = () => {
      mine.mode = 'copy';
      if (pending === mine) api.changed();
    };
    try {
      Promise.resolve(
        window.openai.sendFollowUpMessage({
          prompt: mine.prompt,
          title: mine.title,
        }),
      ).catch(failed);
    } catch (e) {
      failed();
    }
  }

  const api = {
    config,
    changed: () => {},
    // Called inside the click, because Codex only accepts a follow-up from a user action. Only the values the
    // action needs are sent; names, evidence and prices are looked up again from the run's own files.
    send(payload, undo) {
      const request = payload.request;
      const keys = config.fields[request];
      if (!keys) return 'This view can’t send that. Ask in chat.';
      const values = {};
      keys.forEach((k) => {
        if (payload[k] !== undefined) values[k] = payload[k];
      });
      const id = newId();
      const label = labelOf(request, payload).replace(/\s+/g, ' ').trim();
      const short = label.length > 180 ? label.slice(0, 179) + '…' : label;
      const message = {
        v: 1,
        run: config.run,
        rev: config.rev,
        id,
        sent_before: sentBefore,
        action: request,
        values,
        swipes: changedSwipes(),
      };
      const prompt =
        'Build TAM: ' +
        short +
        '\n\n' +
        config.marker +
        '\n' +
        JSON.stringify(message);
      if (prompt.length > MAX_PROMPT)
        return 'That’s too much to send from this view. Paste it in chat instead.';
      pending = {
        id,
        request,
        prompt,
        label: short,
        title: 'Build TAM: ' + short,
        undo,
      };
      sentBefore = sentBefore.concat([id]).slice(-20);
      deliver();
      remember();
      return '';
    },
    pending: () => pending,
    again() {
      deliver();
      api.changed();
    },
    dismiss() {
      pending = null;
      api.changed();
    },
    undo() {
      const p = pending;
      pending = null;
      if (p) p.undo();
    },
    async copyRequest() {
      await navigator.clipboard.writeText(pending.prompt);
    },
    setSwipes(next) {
      swipes = copy(next);
      remember();
    },
    unsaved: () => unsaved,
    lastY: () => lastY,
    top() {
      root.scrollIntoView({ block: 'start' });
    },
  };
  // Only real input counts: redrawing the page moves focus too.
  ['pointerdown', 'keydown'].forEach((t) =>
    document.addEventListener(
      t,
      (e) => {
        if (!e.target.getBoundingClientRect || e.target === document.body)
          return;
        const r = e.target.getBoundingClientRect();
        lastY =
          (t === 'pointerdown' ? e.clientY : r.bottom) -
          root.getBoundingClientRect().top;
      },
      true,
    ),
  );
  window.TAM_INLINE = api;
})();
