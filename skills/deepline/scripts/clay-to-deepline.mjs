#!/usr/bin/env node
// Clay workspace -> Deepline Plays. Read-only against Clay; never runs a paid Deepline call.
//
//   node clay-to-deepline.mjs export  <dir> [--rows 25] (--tables t_a,t_b | --workspace)   # clay CLI -> <dir>
//   node clay-to-deepline.mjs compile <dir>                                 # <dir> -> <dir>/plays/*.play.ts + report
//   node clay-to-deepline.mjs sample  <dir> --table t_x --column "Work Email" [--rows 3 | --row-ids r_a,r_b]  # one column's play
//   node clay-to-deepline.mjs parity  <dir>                                 # formula cells vs Clay's stored values
//   node clay-to-deepline.mjs workflow-cost <dir> <wf_id> [--limit N]       # Clay-metered credits per completed workflow run
//   node clay-to-deepline.mjs check   <dir>                                 # deepline plays check on every play (free)
//   node clay-to-deepline.mjs signals <dir> [--signals td_a,td_b]           # Clay Signals -> Monitor Fleet drafts + report
//   node clay-to-deepline.mjs selftest                                      # Clay-semantics assertions, no network
//
// Requires: `clay` CLI logged in to the source workspace (`clay workspaces switch <id>`), `deepline` CLI for
// compile (tool schemas via `deepline describe`), check and signals. No npm dependencies.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const [cmd, dir, ...rest] = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : dflt;
};
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeJson = (p, v) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 1));
};
const run = (bin, args) =>
  new Promise((resolve) => {
    const p = spawn(bin, args);
    let out = '',
      err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => resolve({ code, out, err }));
  });
async function pool(items, n, fn) {
  const res = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) {
        const k = i++;
        res[k] = await fn(items[k]);
      }
    }),
  );
  return res;
}
async function clay(...args) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await run('clay', args);
    if (r.code === 0) return JSON.parse(r.out);
    if (attempt === 2)
      throw new Error(
        `clay ${args.join(' ')} failed (exit ${r.code}): ${r.err.slice(0, 300)}`,
      );
  }
}

// ---------------------------------------------------------------- export (read-only)
async function exportWorkspace() {
  const paged = async (noun) => {
    const out = [];
    let cursor;
    do {
      const d = await clay(
        noun,
        'list',
        '--limit',
        '100',
        ...(cursor ? ['--cursor', cursor] : []),
      );
      out.push(...(d.data || []));
      cursor = d.data?.length ? d.cursor : undefined;
    } while (cursor);
    return out;
  };
  const { values } = parseArgs({
    args: rest,
    strict: true,
    allowPositionals: false,
    options: {
      workspace: { type: 'boolean', multiple: true },
      tables: { type: 'string', multiple: true },
      rows: { type: 'string', multiple: true },
    },
  });
  if (
    dir.startsWith('-') ||
    Object.values(values).some((args) => args.length !== 1)
  )
    throw new Error(
      'Specify the output directory and each export option once.',
    );
  const workspace = values.workspace?.[0] === true;
  if (workspace === Boolean(values.tables))
    throw new Error(
      'Choose --tables t_a,t_b or explicitly authorize --workspace.',
    );
  const selected = [...new Set((values.tables?.[0] ?? '').split(','))];
  if (!workspace && selected.some((id) => !/^t_[a-zA-Z0-9_-]+$/.test(id)))
    throw new Error('Pass a comma-separated list of Clay table IDs.');
  const rowsOption = values.rows?.[0] ?? '25';
  const n = Number(rowsOption);
  if (!/^\d+$/.test(rowsOption) || !Number.isSafeInteger(n))
    throw new Error('Expected a non-negative row count.');
  const inv = {
    workspace: {},
    exportedAt: new Date().toISOString(),
    workbooks: [],
    tables: [],
    workflows: [],
    functions: [],
  };
  if (workspace) {
    const who = await clay('whoami');
    inv.workspace = who.workspace || who;
    for (const noun of ['workbooks', 'tables', 'workflows', 'functions'])
      inv[noun] = await paged(noun);
  } else {
    inv.tables = selected.map((id) => ({ id, name: id }));
  }
  writeJson(`${dir}/inventory.json`, inv);
  await pool(inv.tables, 6, async (t) =>
    writeJson(
      `${dir}/columns/${t.id}.json`,
      await clay('tables', 'columns', 'get', t.id),
    ),
  );
  await pool(inv.functions, 6, async (f) =>
    writeJson(
      `${dir}/functions/${f.id}.json`,
      await clay('functions', 'get', f.id),
    ),
  );
  // Which connection each action ran on: the workspace's own key, or Clay's shared one (isClayManaged).
  // `app-accounts list` needs a connection type, so ask for every vendor the actions name; unknown types just fail.
  const accounts = {};
  if (workspace) {
    const used = new Set();
    const types = new Set(Object.values(CLAY_VENDOR));
    for (const t of inv.tables)
      for (const c of readJson(`${dir}/columns/${t.id}.json`).data || []) {
        const s = c.settings || {};
        if (!s.authAccountId) continue;
        used.add(s.authAccountId);
        types.add(clayVendorOf(s.actionKey));
        types.add(s.actionKey.split('-')[0]);
      }
    for (const t of [
      'clearbit',
      'zero-bounce',
      'hunter',
      'people-data-labs',
      'snov-io',
      'anthropic',
      'openai',
      'google-gemini',
      'google-docs',
    ])
      types.add(t);
    await pool([...types], 4, async (type) => {
      const r = await run('clay', [
        'app-accounts',
        'list',
        '--filter',
        `type=${type}`,
      ]);
      if (r.code === 0)
        for (const a of JSON.parse(r.out).data || [])
          if (used.has(a.id))
            accounts[a.id] = { type: a.type, isClayManaged: a.isClayManaged };
    });
  }
  writeJson(`${dir}/app-accounts.json`, accounts);
  let rows = 0;
  if (n > 0) {
    // `rows list` returns display values only; formulas read structured `fields`, which only `rows get` returns.
    await pool(inv.tables, 4, async (t) => {
      const ids = (
        await clay(
          'tables',
          'rows',
          'list',
          t.id,
          '--limit',
          String(Math.min(n, 100)),
        )
      ).data.map((r) => r.id);
      await pool(ids, 4, async (id) => {
        writeJson(
          `${dir}/rows/${t.id}/${id}.json`,
          await clay('tables', 'rows', 'get', t.id, id),
        );
        rows++;
      });
    });
  }
  // `actionExecutionBalance` exists only on action-execution plans. Its absence marks the legacy plan.
  if (workspace)
    try {
      const b = await clay('credits', 'balance');
      writeJson(`${dir}/billing.json`, {
        actionExecutionPlan: b.actionExecutionBalance != null,
        balance: b.balance,
        actionExecutionBalance: b.actionExecutionBalance ?? null,
      });
    } catch (e) {
      console.error(`warning: billing not captured (${e.message})`);
    }
  console.log(
    JSON.stringify({
      workspace: inv.workspace?.name,
      workbooks: inv.workbooks.length,
      tables: inv.tables.length,
      workflows: inv.workflows.length,
      functions: inv.functions.length,
      rows,
    }),
  );
}

// ---------------------------------------------------------------- Clay formula semantics
// Shared by `parity` (evaluated here) and every generated play (emitted verbatim), so parity tests the shipped code.
const RUNTIME = String.raw`const __clay = (() => {
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d, f) => {
    if (Number.isNaN(d.getTime())) return 'Invalid date';
    if (f === undefined) return d.toISOString().replace(/\.\d{3}Z$/, '+00:00');
    const t = { YYYY: String(d.getUTCFullYear()), MM: pad(d.getUTCMonth() + 1), DD: pad(d.getUTCDate()), HH: pad(d.getUTCHours()), mm: pad(d.getUTCMinutes()), ss: pad(d.getUTCSeconds()) };
    return f.replace(/YYYY|MM|DD|HH|mm|ss/g, (k) => t[k]);
  };
  // Subset of moment/lodash used by Clay formulas, UTC. Extend here when the compile report lists a new helper.
  // Default parameters keep the helpers optional-argument in TypeScript, like moment's own signatures.
  const toDate = (o = undefined) => (o === undefined ? new Date() : o?._d ?? new Date(o));
  const MS = { milliseconds: 1, seconds: 1e3, minutes: 6e4, hours: 36e5, days: 864e5, weeks: 6048e5 };
  const moment = (x = undefined) => {
    const d = toDate(x);
    return {
      _d: d,
      format: (f = undefined) => fmt(d, f),
      toISOString: () => d.toISOString(),
      isSame: (o = undefined, unit = 'day') => fmt(d, unit === 'day' ? 'YYYY-MM-DD' : undefined) === fmt(toDate(o), unit === 'day' ? 'YYYY-MM-DD' : undefined),
      isSameOrAfter: (o = undefined) => d.getTime() >= toDate(o).getTime(),
      diff: (o = undefined, unit = 'milliseconds') => Math.trunc((d.getTime() - toDate(o).getTime()) / (MS[String(unit).replace(/s?$/, 's')] ?? 1)),
    };
  };
  const _ = { uniq: (a) => (a == null ? [] : [...new Set(a)]), keys: (o) => (o == null ? [] : Object.keys(o)) };
  // formatForJSON escapes text for use inside an already-quoted JSON string (every observed use is '"\\"" + Clay.formatForJSON(x) + "\\""').
  const Clay = { formatForJSON: (v) => JSON.stringify(typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v)).slice(1, -1), formatForAIPrompt: (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : (v ?? '')), formatForJS: (v) => v };
  // A {{column}} reference: CSV seeds arrive as text, so JSON objects/arrays are parsed back and '' means empty.
  const ref = (v) => {
    if (v === null || v === '') return undefined;
    if (typeof v === 'string' && /^[\[{]/.test(v.trim())) { try { return JSON.parse(v); } catch { return v; } }
    return v;
  };
  // {{col}} plus its property path resolves as one lookup: a missing column or path is '' (falsy, and empty in
  // string concatenation), never undefined. Method calls after the path run on the resolved value.
  // A provider that returns a string where Clay's vendor returned a list ({{finder}}?.email?.[0]?.email) still
  // satisfies the path: a string followed by [index].field is that field.
  const get = (v, keys) => {
    let x = ref(v);
    for (let i = 0; i < keys.length; i++) {
      if (x === undefined || x === null) return '';
      if (typeof x === 'string' && typeof keys[i] === 'number' && keys[i] === 0 && typeof keys[i + 1] === 'string') { i++; continue; }
      x = x[keys[i]];
    }
    return x === undefined || x === null ? '' : x;
  };
  // Clay stores formula output as trimmed text, then applies the column's data type.
  const EMAIL = /^[A-Za-z0-9!#$%&'*+/=?^_\x60{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_\x60{|}~-]+)*@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
  const out = (v, type) => {
    if (v === undefined || v === null || (typeof v === 'number' && Number.isNaN(v))) return null;
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v).trim();
    // Clay leaves an over-long formula result empty. Inferred limit: observed data kept 8,055 chars, dropped 8,422.
    if (s === '' || s.length > 8192) return null;
    if (type === 'url') return /^\S+\.[A-Za-z]{2,}\S*$/.test(s) ? s : null;
    if (type === 'email') return EMAIL.test(s) ? s : null;
    if (type === 'date') { const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) || /^\d{4}-\d\d-\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z'); return Number.isNaN(d.getTime()) ? null : d.toISOString(); }
    return s;
  };
  // Drops empty values (Clay removeBlankValues). JSON round-trip also types the result as any for tool inputs.
  const compact = (o) => JSON.parse(JSON.stringify(o, (_k, v) => (v === null || v === '' ? undefined : v)) ?? '{}');
  const list = (...v) => v.flat().filter((x) => x !== undefined && x !== null && x !== '');
  const hubspotType = (t) => ({ '0-1': 'contacts', '0-2': 'companies', '0-3': 'deals', '0-5': 'tickets' })[String(t)] ?? String(t);
  const soqlValue = (v) => "'" + String(v ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  const soql = (object, where, select) => {
    const cols = list(select).join(',') || 'Id';
    const conds = Object.entries(compact(where)).map(([k, v]) => k + ' = ' + soqlValue(v));
    return 'SELECT ' + cols + ' FROM ' + object + (conds.length ? ' WHERE ' + conds.join(' AND ') : '') + ' LIMIT 1';
  };
  const hash = (v) => { let h = 5381; for (const c of JSON.stringify(v)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };
  // Clay waterfall column: the first step formula with a non-empty result, in the user's configured order.
  const waterfall = (...steps) => { for (const s of steps) { const v = s(); if (out(v) !== null && v !== false) return v; } return undefined; };
  // A provider column read by a Clay formula. Clay formulas address Clay's field names ({{finder}}?.email); a Deepline
  // tool response nests them (rawV2.contact.email). A name present on the object resolves directly (Clay's own
  // cells, so parity stays exact); otherwise it resolves to the first non-null field of that name, breadth-first,
  // rawV2 before the rest of the envelope.
  const kids = (o) => (Array.isArray(o) ? o : [o.rawV2 ?? o.raw, ...Object.entries(o).filter(([k]) => k !== 'raw' && k !== 'rawV2' && k !== 'meta').map(([, v]) => v)]).filter((v) => v && typeof v === 'object');
  // A same-named nested field is unwrapped (Prospeo: person.email = { email, status }).
  // A same-named nested field is unwrapped (Prospeo: person.email = { email, status }), as is an email/phone object.
  const unwrap = (x, k) => {
    while (x && typeof x === 'object' && !Array.isArray(x)) { const leaf = k in x ? k : /email$/i.test(k) && 'email' in x ? 'email' : /phone$/i.test(k) && 'phone' in x ? 'phone' : null; if (!leaf) break; x = x[leaf]; }
    return x;
  };
  // Vendor fields renamed between the API version Clay calls and the one Deepline calls.
  const ALIASES = { most_probable_email: ['most_probable_work_email'], most_probable_phone: ['most_probable_mobile_phone'] };
  const find1 = (o, k) => { const q = [o]; for (let n = 0; q.length && n < 5000; n++) { const x = q.shift(); const v = Array.isArray(x) ? undefined : unwrap(x[k], k); if (v !== undefined && v !== null) return v; q.push(...kids(x)); } return undefined; };
  const find = (o, k) => { for (const name of [k, ...(ALIASES[k] || [])]) { const v = find1(o, name); if (v !== undefined) return v; } return undefined; };
  // Clay wraps some provider results in data/person/result; a Deepline response without that wrapper passes through.
  const WRAPPERS = new Set(['data', 'person', 'result']);
  const view = (v) => { const o = ref(v); if (!o || typeof o !== 'object') return o; return new Proxy(o, { get: (t, k) => { if (typeof k !== 'string') return t[k]; const x = k in t ? t[k] : find(t, k) ?? (WRAPPERS.has(k) && !Array.isArray(t) ? t : undefined); return x && typeof x === 'object' ? view(x) : x; } }); };
  // Clay does not run a column whose required input is empty.
  const hasRequired = (input, keys) => keys.every((k) => { const v = input?.[k]; return v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length); });
  const nameParts = (n) => String(n ?? '').trim().split(/\s+/).filter(Boolean);
  const firstName = (n) => nameParts(n)[0] ?? '';
  const lastName = (n) => nameParts(n).slice(1).join(' ');
  // Clay Google company-to-domain: the first organic result's host, without www. No result is no record.
  const searchDomain = (r) => { const o = r && typeof r === 'object' ? find(r, 'organic') : undefined; const url = Array.isArray(o) ? o[0]?.link : undefined; try { const domain = url && new URL(url).hostname.replace(/^www\./, ''); return domain ? { domain, url } : undefined; } catch { return undefined; } };
  // The entity id a search returned (Crunchbase entities[].uuid, Dealroom items[].id), for the follow-up lookup.
  const entityId = (r) => { const x = r && typeof r === 'object' ? find(r, 'entities') ?? find(r, 'items') : undefined; const e = Array.isArray(x) ? x[0] : undefined; return e?.uuid ?? e?.id ?? undefined; };
  const linkedinSlug = (u) => (String(u ?? '').match(/linkedin\.com\/in\/([^/?#]+)/i) || [])[1] ?? String(u ?? '');
  // Clay cross-table lookup. 'table' is the target table as rows keyed by Clay column name (Clay's CSV export);
  // a hit returns the row the way Clay does: { record } or { records, numberOfResults }.
  const lookupRows = (table, column, op, value) => {
    if (!Array.isArray(table)) throw new Error('Clay cross-table lookup: pass the target table CSV as input.lookup_<tableId>');
    const v = String(value ?? '').trim().toLowerCase();
    if (!v) return [];
    return table.filter((r) => { const x = String(r[column] ?? '').trim().toLowerCase(); return op === 'CONTAIN' ? x.includes(v) : x === v; })
      .map((r) => compact(r));
  };
  const lookup = (table, column, op, value) => { const [record] = lookupRows(table, column, op, value); return record ? { record } : undefined; };
  const lookupMany = (table, column, op, value) => { const records = lookupRows(table, column, op, value); return records.length ? { records, numberOfResults: records.length } : undefined; };
  return { moment, _, Clay, ref, get, out, compact, lookup, lookupMany, list, hubspotType, soql, hash, waterfall, firstName, lastName, linkedinSlug, view, hasRequired, searchDomain, entityId };
})();
const { moment, _, Clay } = __clay;
export { __clay, moment, _, Clay };
`;
// The play bundler reads 'from "..."' / 'import("...")' inside string literals as module specifiers. A unicode
// escape keeps the same string (and the same identifier, e.g. Array.from) while hiding it from that scan.
const hideSpecifiers = (js) =>
  js
    .replace(/\bfrom(\s*["'\x60])/g, 'fro\\u006d$1')
    .replace(/\bimport(\s*\(?\s*["'\x60])/g, '\\u0069mport$1')
    .replace(/\brequire(\s*\(\s*["'\x60])/g, 'requir\\u0065$1');

const REF = /\{\{\s*(f_[A-Za-z0-9_]+)\s*\}\}/g;
const refsOf = (s) => [...String(s ?? '').matchAll(REF)].map((m) => m[1]);
// Clay allows raw newlines inside string literals; JS does not.
function parseable(js) {
  for (const candidate of [js, js.replace(/\r?\n/g, '\\n')]) {
    try {
      new Function('row', `return (${candidate});`);
      return candidate;
    } catch {}
  }
  return null;
}
// `{{f_x}}` -> referenced value. Values come from Clay cells in parity and from row aliases in plays.
// `{{f_x}}?.a?.["b"]?.[0]` (property accesses only, not method calls) becomes one path lookup.
const CHAIN =
  /\{\{\s*(f_[A-Za-z0-9_]+)\s*\}\}((?:\??\.[A-Za-z_$][\w$]*(?![\w$]*\s*(?:\?\.)?\()|(?:\?\.)?\[\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\d+)\s*\])*)/g;
const KEY =
  /\??\.([A-Za-z_$][\w$]*)|(?:\?\.)?\[\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\d+)\s*\]/g;
const pathKeys = (chain) =>
  [...chain.matchAll(KEY)].map((m) =>
    m[1] !== undefined
      ? m[1]
      : /^\d+$/.test(m[2])
        ? Number(m[2])
        : m[2].startsWith("'")
          ? m[2].slice(1, -1).replace(/\\'/g, "'")
          : JSON.parse(m[2]),
  );
const translate = (formula, toRef) =>
  formula.replace(
    CHAIN,
    (_m, id, chain) =>
      `__clay.get(${toRef(id)}, ${JSON.stringify(pathKeys(chain))})`,
  );
const clayCellRef = (cell, col) => {
  if (!cell || cell.status !== 'success') return undefined;
  // Formulas read an action/source column's structured `fields`; its `value` is only a display string
  // ("❌ No Record Found"), so a column without fields reads as empty.
  if (col && col.type !== 'basic') return cell.fields ?? undefined;
  return cell.value ?? undefined;
};

// ---------------------------------------------------------------- action mapping
// Each adapter turns Clay inputsBinding (name -> TS expression) into a Deepline tool input (param -> TS expression).
// `b.pick(...names)` returns the first bound expression; `b.prefixed('fields|')` returns {suffix: expr}.
const obj = (m) =>
  `{ ${Object.entries(m)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${JSON.stringify(k)}: ${v}`)
    .join(', ')} }`;
const compactObj = (m) => `__clay.compact(${obj(m)})`;
const EMAIL_VERIFY = {
  tool: 'bounceban_verify_single',
  input: (b) => ({ email: b.pick('email') }),
};
const WORK_EMAIL = {
  tool: 'datagma_find_email',
  note: 'Clay chains finders by runIf; consider one prebuilt/name-and-domain-to-email-waterfall call instead.',
  input: (b) => ({
    full_name: b.pick('full_name', 'fullname', 'name'),
    company_domain: b.pick(
      'company_domain',
      'domain',
      'website',
      'company_url',
    ),
    company_name: b.pick('company_name', 'company'),
  }),
};
const PERSON_ENRICH = {
  tool: 'crustdata_v3_person_enrich',
  input: (b) => ({
    professional_network_profile_urls: b.list(
      'person_identifier',
      'socialMediaProfile',
      'linkedin_url',
      'profile_url',
    ),
    business_emails: b.list('email'),
  }),
};
const LINKEDIN_FIND = {
  tool: 'limadata_find_person_profiles',
  input: (b) => ({
    full_name: b.pick('full_name', 'name') ?? "''",
    email: b.pick('email', 'email_address', 'work_email', 'personal_email'),
    company_domain: b.pick('company_domain', 'domain'),
    company_name: b.pick('company_name', 'company'),
  }),
};
const EMAIL_TO_LINKEDIN = {
  tool: 'leadmagic_email_to_profile',
  input: (b) => ({
    email: b.pick('email', 'work_email'),
    personal_email: b.pick('personalEmail', 'personal_email'),
  }),
};
const MOBILE = {
  tool: 'leadmagic_mobile_finder',
  input: (b) => ({
    profile_url: b.pick(
      'profile_url',
      'linkedin_url',
      'personal_linkedin_url',
      'search_input',
      'linkedin_profile_url',
    ),
    email: b.pick('email'),
  }),
};
const DOMAIN_FIND = {
  tool: 'akta_company_search',
  input: (b) => ({ query: b.pick('companyName', 'company_name', 'query') }),
};
const NAME = (b) => b.pick('full_name', 'fullname', 'name');
const DOMAIN = (b) =>
  b.pick('company_domain', 'domain', 'website', 'company_url');
const WORK_EMAIL_POOL = [
  WORK_EMAIL,
  {
    tool: 'leadmagic_email_finder',
    input: (b) => ({
      first_name: `__clay.firstName(${NAME(b)})`,
      last_name: `__clay.lastName(${NAME(b)})`,
      domain: DOMAIN(b),
      company_name: b.pick('company_name', 'company'),
    }),
  },
  {
    tool: 'prospeo_enrich_person',
    input: (b) => ({
      full_name: NAME(b),
      company_domain: DOMAIN(b),
      company_name: b.pick('company_name', 'company'),
    }),
  },
  {
    tool: 'hunter_email_finder',
    input: (b) => ({
      full_name: NAME(b),
      domain: DOMAIN(b),
      company: b.pick('company_name', 'company'),
    }),
  },
  {
    tool: 'icypeas_email_search',
    input: (b) => ({
      firstname: `__clay.firstName(${NAME(b)})`,
      lastname: `__clay.lastName(${NAME(b)})`,
      domainOrCompany: DOMAIN(b) ?? "''",
      wait_for_completion: 'true',
      max_wait_ms: '120000',
    }),
  },
  {
    tool: 'findymail_find_from_name',
    input: (b) => ({ name: NAME(b) ?? "''", domain: DOMAIN(b) ?? "''" }),
  },
  // Finders no Clay table here used: they keep a waterfall of missing vendors on distinct providers.
  {
    tool: 'limadata_find_work_email',
    input: (b) => ({
      full_name: NAME(b) ?? "''",
      company_domain: DOMAIN(b) ?? "''",
    }),
  },
  {
    tool: 'trykitt_find_email',
    input: (b) => ({ fullName: NAME(b) ?? "''", domain: DOMAIN(b) ?? "''" }),
  },
  {
    tool: 'quickenrich_employee_email_enrich',
    input: (b) => ({
      first_name: `__clay.firstName(${NAME(b)})`,
      last_name: `__clay.lastName(${NAME(b)})`,
      company_url: DOMAIN(b),
      linkedin_url: b.pick('linkedin_url'),
    }),
  },
];
const PERSON_POOL = [
  PERSON_ENRICH,
  {
    tool: 'peopledatalabs_enrich_contact',
    input: (b) => ({
      email: b.pick('email'),
      name: b.pick('fullname', 'name'),
      profile: b.pick('person_identifier', 'linkedin_url'),
    }),
  },
  {
    tool: 'aviato_person_enrich',
    input: (b) => ({
      email: b.pick('email'),
      linkedinURL: b.pick('person_identifier', 'linkedin_url'),
    }),
  },
  {
    tool: 'contactout_enrich_person',
    input: (b) => ({
      email: b.pick('email'),
      linkedin_url: b.pick('person_identifier', 'linkedin_url'),
      full_name: b.pick('fullname', 'name'),
    }),
  },
];
const LINKEDIN_POOL = [
  LINKEDIN_FIND,
  {
    tool: 'peopledatalabs_enrich_contact',
    input: (b) => ({
      name: b.pick('full_name', 'name'),
      email: b.pick('email', 'email_address'),
      company: b.pick('company_domain', 'domain', 'company_name', 'company'),
    }),
  },
  {
    tool: 'datagma_enrich_person',
    input: (b) => ({
      fullName: b.pick('full_name', 'name'),
      email: b.pick('email', 'email_address'),
      domain: b.pick('company_domain', 'domain'),
      companyName: b.pick('company_name', 'company'),
    }),
  },
];
const DOMAIN_POOL = [
  DOMAIN_FIND,
  {
    tool: 'peopledatalabs_enrich_company',
    input: (b) => ({ name: b.pick('companyName', 'company_name', 'query') }),
  },
  {
    tool: 'crustdata_v3_company_enrich',
    input: (b) => ({ names: b.list('companyName', 'company_name', 'query') }),
  },
];
const CO_SITE = (b) => b.pick('company_identifier', 'website', 'domain');
const COMPANY_POOL = [
  {
    tool: 'prospeo_enrich_company',
    input: (b) => ({
      company_website: CO_SITE(b),
      company_linkedin_url: b.pick('linkedin'),
      company_name: b.pick('companyName'),
    }),
  },
  {
    tool: 'peopledatalabs_enrich_company',
    input: (b) => ({ domain: CO_SITE(b), name: b.pick('companyName') }),
  },
  {
    tool: 'crustdata_v3_company_enrich',
    input: (b) => ({
      domains: b.list('company_identifier', 'website', 'domain'),
    }),
  },
  {
    tool: 'aviato_company_enrich',
    input: (b) => ({ website: CO_SITE(b), linkedinURL: b.pick('linkedin') }),
  },
];
const SF_FIELDS = (b, std) => {
  const f = b.prefixed('object_fields|');
  const top = {};
  for (const [clayKey, param] of Object.entries(std))
    if (f[clayKey] !== undefined) {
      top[param] = f[clayKey];
      delete f[clayKey];
    }
  return { ...top, fields: Object.keys(f).length ? compactObj(f) : undefined };
};
const SF_STD = {
  Email: 'email',
  FirstName: 'first_name',
  LastName: 'last_name',
  Title: 'title',
  Phone: 'phone',
};
// Same vendor first: a Clay step on Findymail stays on Findymail, so the user's waterfall keeps its order and vendors.
// A vendor Deepline does not carry gets a substitute; the report marks it `substitute` with the original vendor.
const WIZA = (level) => ({
  tool: 'wiza_reveal_person',
  input: (b) => ({
    full_name: b.pick('full_name'),
    company_domain: b.pick('domain'),
    company_name: b.pick('company'),
    profile_url: b.pick('profile_url'),
    email: b.pick('email'),
    enrichment_level: JSON.stringify(level),
  }),
});
const BY_DOMAIN = (b) =>
  b.pick('company_domain', 'domain', 'company_identifier');
const DEALROOM_ID = {
  tool: 'dealroom_search_companies',
  input: (b) => ({
    keyword: BY_DOMAIN(b),
    keyword_type: "'website_domain'",
    limit: '1',
    fields: "'id,name'",
  }),
  required: ['keyword'],
};
// An empty domain leaves `query` empty, so hasRequired skips the call.
const CRUNCHBASE_ID = {
  tool: 'crunchbase_search_organizations',
  input: (b) => ({
    field_ids: "['identifier']",
    query: `__clay.list(${BY_DOMAIN(b) ?? 'undefined'}).map((d) => ({ type: 'predicate', field_id: 'website_url', operator_id: 'domain_eq', values: [d] }))`,
    limit: '1',
  }),
};
const ACTIONS = {
  'findymail-find-work-email': {
    tool: 'findymail_find_from_name',
    input: (b) => ({
      name: b.pick('full_name') ?? "''",
      domain: b.pick('company_domain') ?? "''",
    }),
  },
  'findymail-validate-email': {
    tool: 'findymail_verify_email',
    input: (b) => ({ email: b.pick('email') }),
  },
  'validate-email': {
    tool: 'zerobounce_validate',
    input: (b) => ({ email: b.pick('email') }),
  },
  'find-email-v2': {
    tool: 'hunter_email_finder',
    input: (b) => ({
      full_name: b.pick('full_name'),
      domain: b.pick('domain'),
    }),
  },
  'prospeo-find-work-email-v2': {
    tool: 'prospeo_enrich_person',
    input: (b) => ({
      full_name: b.pick('full_name'),
      company_domain: b.pick('company_domain'),
    }),
  },
  'prospeo-find-mobile-number': {
    tool: 'prospeo_enrich_person',
    input: (b) => ({
      linkedin_url: b.pick('personal_linkedin_url'),
      enrich_mobile: 'true',
    }),
  },
  'datagma-find-work-email-v3': WORK_EMAIL,
  'datagma-enrich-person': {
    tool: 'datagma_enrich_person',
    input: (b) => ({ linkedin: b.pick('data'), fullName: b.pick('fullName') }),
  },
  'datagma-find-social-profile': {
    tool: 'datagma_enrich_person',
    input: (b) => ({
      fullName: b.pick('full_name'),
      email: b.pick('email'),
      domain: b.pick('company_domain'),
    }),
  },
  'leadmagic-find-work-email': {
    tool: 'leadmagic_email_finder',
    input: (b) => ({
      first_name: `__clay.firstName(${b.pick('name')})`,
      last_name: `__clay.lastName(${b.pick('name')})`,
      domain: b.pick('domain'),
    }),
  },
  'icypeas-find-email-v2': {
    tool: 'icypeas_email_search',
    input: (b) => ({
      firstname: `__clay.firstName(${b.pick('fullname')})`,
      lastname: `__clay.lastName(${b.pick('fullname')})`,
      domainOrCompany: b.pick('domain') ?? "''",
      wait_for_completion: 'true',
      max_wait_ms: '120000',
    }),
  },
  'wiza-find-email': WIZA('partial'),
  'wiza-find-work-email': WIZA('partial'),
  'wiza-find-linkedin-profile': WIZA('none'),
  'wiza-find-phone': WIZA('phone'),
  'fullenrich-find-work-email': {
    tool: 'fullenrich_bulk_enrich',
    input: (b) => ({
      name: "'clay-migration'",
      data: `[__clay.compact({ first_name: __clay.firstName(${b.pick('full_name')}), last_name: __clay.lastName(${b.pick('full_name')}), domain: ${b.pick('domain') ?? 'undefined'}, company_name: ${b.pick('company_name') ?? 'undefined'}, linkedin_url: ${b.pick('linkedin_url') ?? 'undefined'}, enrich_fields: ['contact.emails'] })]`,
      wait_for_completion: 'true',
    }),
  },
  'enrich-person': {
    tool: 'peopledatalabs_enrich_contact',
    input: (b) => ({
      email: b.pick('email'),
      name: b.pick('name'),
      company: b.pick('companyName'),
      profile: b.pick('socialMediaProfile'),
    }),
  },
  'contactout-social-url-from-email': {
    tool: 'contactout_enrich_person',
    input: (b) => ({ email: b.pick('personalEmail') }),
  },
  'aviato-find-personal-linkedin': {
    tool: 'aviato_person_enrich',
    input: (b) => ({ email: b.pick('email') }),
  },
  'forager-find-phone-numbers': {
    tool: 'forager_person_contacts_lookup_phone_numbers',
    input: (b) => ({
      linkedin_public_identifier: `__clay.linkedinSlug(${b.pick('linkedin_url')})`,
    }),
  },
  'upcell-find-mobile-number': {
    tool: 'upcell_enrich_contact',
    input: (b) => ({
      linkedinUrl: b.pick('profile_url'),
      fields: "['mobile']",
    }),
  },
  'meer-screen-phone-number': {
    tool: 'meerapi_check_phone_number',
    input: (b) => ({ phone_number: b.pick('phone_number', 'phone', 'number') }),
  },
  // Substitutes: Clay vendor not in Deepline. `alts` is an ordered pool: compile takes the first tool this table does
  // not already call with the same input, so a waterfall of N missing vendors still tries N different providers.
  'enrichley-verify-email': {
    alts: [
      EMAIL_VERIFY,
      { tool: 'zerobounce_validate', input: EMAIL_VERIFY.input },
      { tool: 'findymail_verify_email', input: EMAIL_VERIFY.input },
    ],
  },
  'clearout-validate-phone': {
    tool: 'ipqs_phone_validate',
    input: (b) => ({ phone: b.pick('number', 'phone') }),
  },
  ...Object.fromEntries(
    [
      'smarte-find-work-email',
      'enrow-find-work-email',
      'dropcontact-find-work-email',
      'dropcontact-enrich-person',
    ].map((k) => [k, { alts: WORK_EMAIL_POOL }]),
  ),
  ...Object.fromEntries(
    [
      'enrich-person-with-mixrank-v2',
      'enrich-person-and-company',
      'snov-enrich-person-by-email',
      'mixrank-enrich-email-address',
      'bytemine-enrich-person',
    ].map((k) => [k, { alts: PERSON_POOL }]),
  ),
  ...Object.fromEntries(
    [
      'enrich-company-with-mixrank-v2',
      'enrich-company',
      'hg-insights-enrich-company',
    ].map((k) => [k, { alts: COMPANY_POOL }]),
  ),
  'pdl-enrich-company-v3': {
    tool: 'peopledatalabs_enrich_company',
    input: (b) => ({ domain: b.pick('website'), name: b.pick('name') }),
  },
  // Dealroom and Crunchbase look up by their own entity id: `resolve` finds it by domain, then the tool runs on it
  // (its input reads `id`). Both run on the customer's own key.
  'dealroom-get-fundraising-data': {
    resolve: DEALROOM_ID,
    tool: 'dealroom_get_company_by_id',
    input: () => ({
      id: 'id',
      fields:
        "'id,name,total_funding,total_funding_currency,last_funding,last_funding_date,fundings'",
    }),
  },
  'dealroom-get-company-valuation': {
    resolve: DEALROOM_ID,
    tool: 'dealroom_get_company_fundings',
    input: () => ({ id: 'id' }),
    note: 'Valuation is on each Dealroom funding round (items[].valuation).',
  },
  'crunchbase-enrich-company-financials': {
    resolve: CRUNCHBASE_ID,
    tool: 'crunchbase_get_organization',
    input: () => ({
      entity_id: 'id',
      field_ids: JSON.stringify([
        'identifier',
        'funding_total',
        'equity_funding_total',
        'last_funding_total',
        'last_funding_type',
        'last_funding_at',
        'num_funding_rounds',
        'funding_stage',
        'valuation',
        'valuation_date',
      ]),
    }),
  },
  ...Object.fromEntries(
    ['harmonic-get-fundraising-data'].map((k) => [
      k,
      {
        alts: [
          {
            tool: 'leadmagic_company_funding',
            input: (b) => ({
              company_domain: b.pick(
                'company_domain',
                'domain',
                'company_identifier',
              ),
            }),
          },
          {
            tool: 'aviato_get_company_funds',
            input: (b) => ({
              website: b.pick('company_domain', 'domain', 'company_identifier'),
              page: '0',
              perPage: '25',
            }),
          },
        ],
      },
    ]),
  ),
  'predict-leads-get-job-openings-for-company-v3': {
    tool: 'predictleads_company_job_openings',
    input: (b) => ({ company_id_or_domain: b.pick('unparsedDomain') }),
    note: 'Clay jobTitleFilter is applied by a follow-up filter, not an input.',
  },
  'hg-insights-get-company-tech-stack': {
    tool: 'buyercaddy_list_company_products',
    input: (b) => ({ companyDomain: b.pick('company_identifier') }),
  },
  'linkedin-find-post-audience': {
    tool: 'harvestapi_get_post_reactions',
    input: (b) => ({ post: b.pick('urn') }),
  },
  'find-lists-of-people-with-mixrank': {
    tool: 'harvestapi_search_leads',
    input: (b) => ({
      currentCompanies: b.pick('company_identifier'),
      currentJobTitles: b.pick('job_title_keywords'),
    }),
  },
  ...Object.fromEntries(
    [
      'champify-find-linkedin-profile',
      'reverse-contact-find-linkedin-profile',
      'livedata-find-linkedin-profile',
    ].map((k) => [k, { alts: LINKEDIN_POOL }]),
  ),
  'leadmagic-find-linkedin-profile': EMAIL_TO_LINKEDIN,
  // Clay's Google action is a Google search; Deepline runs the same search through Serper (`out` shapes the result).
  'google-company-to-domain': {
    tool: 'serper_google_search',
    input: (b) => ({
      query: b.pick('query', 'companyName', 'company_name'),
      num: '1',
    }),
    out: 'searchDomain',
    note: 'Google search via Serper; domain = first organic result host.',
  },
  ...Object.fromEntries(
    [
      'get-domain-from-company-name',
      'hg-insights-find-domain-from-company-name',
    ].map((k) => [k, { alts: DOMAIN_POOL }]),
  ),
  'leadmagic-find-mobile-number': MOBILE,
  ...Object.fromEntries(
    ['lyne-find-mobile-number', 'zeliq-find-phone'].map((k) => [
      k,
      {
        alts: [
          MOBILE,
          {
            tool: 'prospeo_enrich_person',
            input: (b) => ({
              linkedin_url: MOBILE.input(b).profile_url,
              enrich_mobile: 'true',
            }),
          },
        ],
      },
    ]),
  ),
  'contactout-find-phone': {
    tool: 'contactout_linkedin_contact_info',
    input: (b) => ({
      profile: b.pick('linkedin_url') ?? "''",
      include_phone: 'true',
    }),
  },
  'hubspot-lookup-object': {
    tool: 'hubspot_search_objects',
    input: (b) => {
      const f = b.prefixed('fields|');
      delete f.fieldsToFilterBy;
      delete f.searchOperator;
      const filters = Object.entries(f).map(
        ([prop, v]) =>
          `{ propertyName: ${JSON.stringify(prop)}, operator: 'EQ', value: ${v} }`,
      );
      return {
        object_type: `__clay.hubspotType(${b.pick('objectTypeId')})`,
        filter_groups: `[{ filters: [${filters.join(', ')}].filter((f) => f.value !== undefined && f.value !== '') }]`,
        limit: b.pick('limit') && `Number(${b.pick('limit')})`,
      };
    },
  },
  'hubspot-update-object': {
    tool: 'hubspot_update_object',
    input: (b) => ({
      object_type: `__clay.hubspotType(${b.pick('objectTypeId')})`,
      object_id: `String(${b.pick('objectId')})`,
      properties: compactObj(b.prefixed('fields|')),
    }),
  },
  'hubspot-create-object': {
    tool: 'hubspot_create_object',
    input: (b) => ({
      object_type: `__clay.hubspotType(${b.pick('objectTypeId')})`,
      properties: compactObj(b.prefixed('fields|')),
    }),
  },
  'salesforce-lookup-record-v2': {
    tool: 'salesforce_query',
    input: (b) => ({
      soql: `__clay.soql(${b.pick('object_type')}, ${obj(b.prefixed('dynamicFields|searchFor|'))}, ${b.pick('dynamicFields|object_fields') ?? 'undefined'})`,
    }),
  },
  'salesforce-lookup-via-soql': {
    tool: 'salesforce_query',
    input: (b) => ({ soql: b.pick('soql_query') }),
  },
  'update-object': {
    tool: (b) =>
      /lead/i.test(b.raw('object_type'))
        ? 'salesforce_update_lead'
        : /account/i.test(b.raw('object_type'))
          ? 'salesforce_update_account'
          : 'salesforce_update_contact',
    input: (b) => ({
      id: `String(${b.pick('recordId')})`,
      ...SF_FIELDS(
        b,
        /account/i.test(b.raw('object_type'))
          ? { Name: 'name', Website: 'website', Description: 'description' }
          : SF_STD,
      ),
    }),
  },
  'create-object': {
    tool: (b) =>
      /lead/i.test(b.raw('object_type'))
        ? 'salesforce_create_lead'
        : /account/i.test(b.raw('object_type'))
          ? 'salesforce_create_account'
          : 'salesforce_create_contact',
    input: (b) => {
      const m = SF_FIELDS(
        b,
        /lead|contact/i.test(b.raw('object_type'))
          ? SF_STD
          : { Name: 'name', Website: 'website' },
      );
      if (/lead/i.test(b.raw('object_type'))) m.company_name ??= "'Unknown'";
      if (/lead|contact/i.test(b.raw('object_type'))) m.last_name ??= "''";
      return m;
    },
  },
  'heyreach-add-lead-to-campaign': {
    tool: 'heyreach_add_to_campaign',
    input: (b) => ({
      campaign_id: `String(${b.pick('campaignId')})`,
      contacts: `[{ first_name: String(${b.pick('firstName') ?? "''"}), last_name: String(${b.pick('lastName') ?? "''"}), linkedin_url: String(${b.pick('profileUrl') ?? "''"}), ...${compactObj({ email: b.pick('emailAddress'), company: b.pick('companyName'), custom_fields: b.pick('customUserFields') && `__clay.ref(${b.pick('customUserFields')})` })} }]`,
    }),
    note: 'Clay location/position have no HeyReach input; pass them in custom_fields if the sequence uses them.',
  },
  'http-api-v2': {
    tool: 'generic_http_request',
    input: (b) => ({
      method:
        b.pick('method') &&
        `/** @type {any} */ (String(${b.pick('method')}).toUpperCase())`,
      url: b.pick('url') ?? "''",
      body_json: b.pick('body') && `__clay.ref(${b.pick('body')})`,
      headers: b.pick('headers') && `__clay.ref(${b.pick('headers')})`,
      follow_redirects:
        b.pick('followRedirects') && `Boolean(${b.pick('followRedirects')})`,
    }),
  },
  'add-row-to-google-sheet': {
    tool: 'google_workspace_write_table',
    note: 'tab_name is not in the Clay binding; defaults to Sheet1.',
    input: (b) => {
      const m = b.prefixed('columnMapping|');
      const cols = Object.keys(m);
      const vals = `[${Object.values(m)
        .map((v) => `__clay.out(${v})`)
        .join(', ')}]`;
      return {
        spreadsheet_id: `String(${b.pick('id')})`,
        tab_name: "'Sheet1'",
        columns: JSON.stringify(cols),
        rows: `[${vals}]`,
        operation_key: `'clay-' + __clay.hash(${vals})`,
      };
    },
  },
};
// Clay-internal or local-only actions: compiled to plain TS, no tool call.
const LOCAL = {
  'normalize-url': (b) =>
    `((u) => { if (!u) return undefined; try { const x = new URL(/^https?:/i.test(u) ? u : 'https://' + u); return ${b.raw('type') && /domain/i.test(b.raw('type')) ? "x.hostname.replace(/^www\\./, '')" : "x.origin + x.pathname.replace(/\\/$/, '')"}; } catch { return u; } })(${b.pick('url') ?? 'undefined'})`,
  'get-keywords': (b) =>
    `((kw, text) => { const t = String(text ?? '').toLowerCase(); const found = String(kw ?? '').split(',').map((k) => k.trim()).filter((k) => k && t.includes(k.toLowerCase())); return { keywordsFound: found.join(','), count: found.length }; })(${b.pick('keyWords') ?? 'undefined'}, ${b.pick('textBody') ?? 'undefined'})`,
};
// Need a decision the config cannot make: emitted as a loud failure with the Clay settings attached.
const REVIEW = {
  'lookup-company-in-other-table':
    'Cross-table company lookup: load the company table export and join by record id.',
  'write-to-other-table-v2':
    'Cross-table write: return these values from this play and feed them to the target table play.',
  'route-row':
    'Row routing: return the routed rows and run the destination table play on them (or a child play call).',
  'trigger-find-people-source':
    'Source trigger: run the destination search play per company.',
  'google-docs-append-text-to-document-v2':
    'No Deepline Google Docs write tool; write to a Sheet or Notion instead.',
  'google-docs-create-document-v2':
    'No Deepline Google Docs write tool; write to a Sheet or Notion instead.',
  'lookup-add-or-update-row-in-google-sheet':
    'Sheet upsert: google_workspace_update_cells needs explicit A1 cell targets; read the sheet first.',
};
// Clay model names -> AI Gateway ids. Clay-hosted models (clay-argon, clay-neon) use the Deepline default.
const MODELS = {
  'claude-sonnet-4-6': 'anthropic/claude-sonnet-4.6',
  'claude-opus-4-6': 'anthropic/claude-opus-4.6',
  'claude-haiku-4-5': 'anthropic/claude-haiku-4.5',
  'gpt-5-mini': 'openai/gpt-6-luna',
  'gpt-5': 'openai/gpt-6.2-sol',
  'gpt-4.1-mini': 'openai/gpt-4.1-mini',
  'gpt-4.1': 'openai/gpt-4.1',
  'gpt-4o-mini': 'openai/gpt-4o-mini',
  'gpt-4o': 'openai/gpt-4o',
};
function aiCallFor(b, raw) {
  const model = b.literal('model');
  const useCase = b.literal('useCase');
  const fields = raw.answerSchemaType?.formulaMap?.fields;
  let jsonSchema;
  if (fields) {
    try {
      const props = JSON.parse(JSON.parse(fields));
      jsonSchema = JSON.stringify({
        type: 'object',
        properties: props,
        required: Object.keys(props),
      });
    } catch {}
  }
  return {
    tool: 'deeplineagent',
    input: {
      prompt: b.pick('prompt') ?? "''",
      model: MODELS[model] && JSON.stringify(MODELS[model]),
      jsonSchema,
      maxToolCalls: useCase === 'claygent' ? undefined : '0',
    },
    note: `Clay ${useCase || 'use-ai'} on ${model || 'default model'}${MODELS[model] ? '' : ' (no gateway equivalent; Deepline default model)'}${useCase === 'claygent' ? '; web research via Deepline Agent tools' : '; tools disabled to match plain LLM'}.`,
  };
}

// Clay vendor behind an action: the connection type when the export resolved it, else the action key. Generic Clay
// action keys hide the vendor (find-email-v2 runs on Hunter).
const CLAY_VENDOR = {
  'find-email-v2': 'hunter',
  'validate-email': 'zero-bounce',
  'enrich-person': 'people-data-labs',
  'enrich-company': 'clearbit',
  'get-domain-from-company-name': 'clearbit',
  'enrich-person-and-company': 'clearbit',
  'pdl-enrich-company-v3': 'people-data-labs',
  'update-object': 'salesforce',
  'create-object': 'salesforce',
  'use-ai': 'ai',
  'http-api-v2': 'http-api',
  'add-row-to-google-sheet': 'google-sheets',
  'lookup-add-or-update-row-in-google-sheet': 'google-sheets',
  'linkedin-find-post-audience': 'linkedin',
  'find-lists-of-people-with-mixrank': 'mixrank',
  'enrich-person-with-mixrank-v2': 'mixrank',
  'enrich-company-with-mixrank-v2': 'mixrank',
  'google-company-to-domain': 'google',
};
const clayVendorOf = (key, acct) =>
  acct?.type ??
  CLAY_VENDOR[key] ??
  key.match(/^(hg-insights|predict-leads|reverse-contact|google-docs)/)?.[1] ??
  key.split('-')[0];
// Clay vendor -> Deepline provider when the names differ. AI models run on deeplineagent.
const SAME_VENDOR = {
  'people-data-labs': 'peopledatalabs',
  pdl: 'peopledatalabs',
  'zero-bounce': 'zerobounce',
  'predict-leads': 'predictleads',
  'google-sheets': 'google_workspace',
  'http-api': 'generic_http',
  anthropic: 'deeplineagent',
  openai: 'deeplineagent',
  'google-gemini': 'deeplineagent',
  ai: 'deeplineagent',
};
// Clay vendor whose capability Deepline runs on another provider: the same search, not a different data source.
const SAME_CAPABILITY = { google: 'serper' };
const sameVendor = (clayVendor, provider) =>
  (SAME_VENDOR[clayVendor] ?? clayVendor).replace(/[-_]/g, '') ===
  String(provider).replace(/[-_]/g, '');
// Key needed in Deepline, from `deepline describe`: required (no managed access), optional (managed by default), or managed.
const deeplineKeyOf = (schema) =>
  schema?.byok?.required
    ? 'required'
    : (schema?.features || []).some((f) => f.name === 'byok')
      ? 'optional'
      : 'managed';

// ---------------------------------------------------------------- compile
const snake = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'col';
function describeTool(tool, cacheDir) {
  const p = `${cacheDir}/${tool}.json`;
  if (!fs.existsSync(p)) {
    let out = null;
    try {
      out = execFileSync('deepline', ['describe', tool, '--json'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {}
    writeJson(p, out ? JSON.parse(out) : { missing: true });
  }
  const d = readJson(p);
  return d.kind === 'tool' ? d : null;
}

const waterfallOf = (s) =>
  s?.formulaType === 'waterfall'
    ? (s.formulaWaterfall || []).map((w) =>
        typeof w === 'string' ? w : (w?.formula ?? ''),
      )
    : [];
// Every Clay expression a column evaluates: formula, waterfall steps, run condition, tool inputs.
const formulasOf = (s) => [
  s?.formulaText,
  s?.conditionalRunFormulaText,
  ...waterfallOf(s),
  ...(s?.inputsBinding || []).flatMap((i) => [
    i.formulaText,
    ...Object.values(i.formulaMap || {}),
  ]),
];

function compileTable(
  t,
  cols,
  toolSchema,
  columnsOf,
  { accounts = {}, providerOf = () => undefined } = {},
) {
  const byId = Object.fromEntries(cols.map((c) => [c.id, c]));
  // Unique aliases: a suffixed duplicate ("enrich_person_2") must not collide with a column named "Enrich person (2)".
  const alias = {};
  const taken = new Set();
  for (const c of cols) {
    const base = snake(c.name);
    let a = base;
    for (let n = 2; taken.has(a); n++) a = `${base}_${n}`;
    taken.add(a);
    alias[c.id] = a;
  }
  const rowRef = (id) =>
    !byId[id]
      ? 'undefined /* deleted Clay column */'
      : byId[id].type === 'action'
        ? `__clay.view(row[${JSON.stringify(alias[id])}])`
        : `row[${JSON.stringify(alias[id])}]`;
  const report = [];
  const steps = [];
  const seed = [];
  const lookups = new Set();
  const calls = {};
  const picked = new Set();
  const chosen = {};
  const norm = (v) => String(SAME_VENDOR[v] ?? v).replace(/[-_]/g, '');
  const tableVendors = new Set(
    cols
      .filter((c) => c.type === 'action')
      .map((c) =>
        norm(
          clayVendorOf(
            c.settings?.actionKey ?? '',
            accounts[c.settings?.authAccountId],
          ),
        ),
      ),
  );
  // Every Clay-authored expression goes to <play>.clay.js (plain JS, not typechecked as TS), keyed by column alias:
  // F = formula columns, IN = tool inputs, IF = run conditions. Parity imports the same module.
  const mod = { F: [], IN: [], IF: [] };
  const fnOf = (body) => `(row) => ${body}`;
  const expr = (formula) => {
    if (formula == null || !String(formula).trim()) return undefined;
    return parseable(translate(String(formula), rowRef)) ?? null;
  };
  // Dependency order: Clay column order, but every step after the steps it reads.
  const deps = (c) =>
    new Set(
      formulasOf(c.settings)
        .flatMap(refsOf)
        .filter((id) => id !== c.id && byId[id]),
    );
  const order = [];
  const state = {};
  const visit = (c) => {
    if (state[c.id]) return;
    state[c.id] = 1;
    for (const d of deps(c)) visit(byId[d]);
    order.push(c);
  };
  cols.forEach(visit);
  const fail = (a, msg) =>
    `      .withColumn(${JSON.stringify(a)}, () => { throw new Error(${JSON.stringify(msg)}); })`;

  for (const c of order) {
    const s = c.settings || {};
    const a = alias[c.id];
    const k = JSON.stringify(a);
    const rec = {
      table: t.name,
      tableId: t.id,
      column: c.name,
      columnId: c.id,
      alias: a,
      type: c.type,
    };
    const dangling = [
      ...new Set(
        formulasOf(s)
          .flatMap(refsOf)
          .filter((id) => !byId[id]),
      ),
    ];
    if (dangling.length) rec.danglingRefs = dangling;
    const wf = waterfallOf(s);
    if (
      c.type === 'source' ||
      (c.type === 'basic' && !s.formulaText && !wf.length)
    ) {
      seed.push(a);
      report.push({ ...rec, kind: 'seed', status: 'compiled' });
      continue;
    }
    if (c.type === 'basic' && wf.length) {
      // Clay waterfall: the first non-empty step, in the user's order. Each step reads a provider column whose own
      // runIf gate (compiled below) skips the call once an earlier step found a value.
      const es = wf.map(expr);
      if (es.some((e) => e == null)) {
        report.push({
          ...rec,
          kind: 'waterfall',
          status: 'needs_review',
          note: 'A waterfall step is not a parseable JS expression.',
        });
        steps.push(
          fail(a, `Clay waterfall ${c.name} needs manual translation`),
        );
        continue;
      }
      report.push({
        ...rec,
        kind: 'waterfall',
        status: dangling.length ? 'needs_review' : 'compiled',
        stepColumns: wf.map((f) =>
          refsOf(f).filter((id) => byId[id]?.type === 'action'),
        ),
      });
      mod.F.push(
        `  // ${c.name} (Clay waterfall, ${es.length} steps in configured order)\n  ${k}: ${fnOf(`__clay.out(__clay.waterfall(${es.map((e) => `() => ${e}`).join(', ')}), ${JSON.stringify(s.dataTypeSettings?.type ?? 'text')})`)},`,
      );
      steps.push(`      .withColumn(${k}, (row: any) => F[${k}](row))`);
      continue;
    }
    if (c.type === 'basic') {
      const e = expr(s.formulaText);
      if (e === null) {
        report.push({
          ...rec,
          kind: 'formula',
          status: 'needs_review',
          note: 'Formula is not a parseable JS expression.',
        });
        steps.push(
          `      // NEEDS REVIEW: unparseable Clay formula ${JSON.stringify(c.name)}\n${fail(a, `Clay formula for ${c.name} needs manual translation`)}`,
        );
        continue;
      }
      const readsAction = refsOf(s.formulaText).some(
        (id) => byId[id] && byId[id].type === 'action',
      );
      report.push({
        ...rec,
        kind: 'formula',
        status: dangling.length ? 'needs_review' : 'compiled',
        ...(readsAction && {
          note: 'Reads a provider output path; confirm the path on a pilot receipt.',
        }),
      });
      mod.F.push(
        `  // ${c.name}\n  ${k}: ${fnOf(`__clay.out(${e}, ${JSON.stringify(s.dataTypeSettings?.type ?? 'text')})`)},`,
      );
      steps.push(`      .withColumn(${k}, (row: any) => F[${k}](row))`);
      continue;
    }
    const key = s.actionKey;
    const raw = Object.fromEntries(
      (s.inputsBinding || []).map((i) => [i.name, i]),
    );
    const b = {
      pick: (...names) => {
        for (const n of names) {
          const e = expr(raw[n]?.formulaText);
          if (e) return e;
        }
        return undefined;
      },
      list: (...names) => {
        const es = names.map((n) => expr(raw[n]?.formulaText)).filter(Boolean);
        return es.length ? `__clay.list(${es.join(', ')})` : undefined;
      },
      prefixed: (p) =>
        Object.fromEntries(
          Object.keys(raw)
            .filter((n) => n.startsWith(p))
            .map((n) => [n.slice(p.length), expr(raw[n].formulaText)])
            .filter(([, v]) => v),
        ),
      raw: (n) => String(raw[n]?.formulaText ?? ''),
      literal: (n) => {
        try {
          return JSON.parse(raw[n]?.formulaText ?? 'null');
        } catch {
          return null;
        }
      },
    };
    const gate = s.conditionalRunFormulaText
      ? expr(s.conditionalRunFormulaText)
      : undefined;
    if (gate) mod.IF.push(`  ${k}: ${fnOf(`Boolean(${gate})`)},`);
    const runIf = gate ? `, { runIf: (row: any) => IF[${k}](row) }` : '';
    if (
      key === 'lookup-row-in-other-table' ||
      key === 'lookup-multiple-rows-in-other-table'
    ) {
      const target = b.literal('tableId');
      const targetCol = (columnsOf(target) || []).find(
        (x) => x.id === b.literal('fields|targetColumn'),
      );
      if (!targetCol) {
        report.push({
          ...rec,
          kind: 'action',
          actionKey: key,
          status: 'needs_review',
          note: `Lookup target ${target} column ${b.literal('fields|targetColumn')} is not in this export.`,
        });
        steps.push(
          fail(
            a,
            `Clay ${key} (${c.name}): target table ${target} was not exported`,
          ),
        );
        continue;
      }
      lookups.add(target);
      report.push({
        ...rec,
        kind: 'lookup',
        actionKey: key,
        status: 'compiled',
        lookupTable: target,
        lookupColumnUpdatedAt: targetCol.updatedAt,
        note: `Needs input.lookup_${target} = target table CSV with Clay column names.`,
      });
      mod.F.push(
        `  // ${c.name} (Clay ${key} on ${target} "${targetCol.name}")\n  ${k}: (row, lookups) => __clay.${key === 'lookup-row-in-other-table' ? 'lookup' : 'lookupMany'}(lookups[${JSON.stringify(target)}], ${JSON.stringify(targetCol.name)}, ${JSON.stringify(b.literal('fields|filterOperator') || 'EQUAL')}, ${b.pick('fields|rowValue') ?? 'undefined'}),`,
      );
      steps.push(
        `      .withColumn(${k}, (row: any) => F[${k}](row, lookups)${runIf})`,
      );
      continue;
    }
    if (LOCAL[key]) {
      report.push({
        ...rec,
        kind: 'local',
        actionKey: key,
        status: 'compiled',
      });
      mod.F.push(
        `  // ${c.name} (Clay ${key})\n  ${k}: ${fnOf(LOCAL[key](b))},`,
      );
      steps.push(`      .withColumn(${k}, (row: any) => F[${k}](row)${runIf})`);
      continue;
    }
    const acct = accounts[s.authAccountId];
    Object.assign(rec, {
      clayVendor: clayVendorOf(key, acct),
      clayKey: acct
        ? acct.isClayManaged
          ? 'clay_managed'
          : 'own'
        : s.authAccountId
          ? 'unknown'
          : 'none',
    });
    const def = ACTIONS[key];
    const specOf = (d) => ({
      tool: typeof d.tool === 'function' ? d.tool(b) : d.tool,
      input: d.input(b),
      note: d.note ?? def?.note,
      out: d.out,
      ...(d.resolve && {
        resolve: {
          tool: d.resolve.tool,
          input: d.resolve.input(b),
          required: d.resolve.required ?? [],
        },
      }),
    });
    const candidates =
      key === 'use-ai'
        ? [aiCallFor(b, raw)]
        : def
          ? (def.alts ?? [def]).map(specOf)
          : [];
    if (!candidates.length) {
      const why =
        REVIEW[key] ||
        `No Deepline mapping for Clay action ${key}: run \`deepline search "<input> -> <output>"\` and add it to ACTIONS.`;
      report.push({
        ...rec,
        kind: 'action',
        actionKey: key,
        status: REVIEW[key] ? 'needs_review' : 'unmapped',
        note: why,
        claySettings: Object.fromEntries(
          Object.entries(raw).map(([n, v]) => [
            n,
            v.formulaText ?? v.formulaMap,
          ]),
        ),
      });
      steps.push(
        `      // NEEDS REVIEW (${key}): ${why}\n${fail(a, `Clay ${key} (${c.name}) is not migrated yet: ${why}`)}`,
      );
      continue;
    }
    // Validate against the live tool schema: drop unknown params, flag missing required ones.
    const checkTool = (tool, given) => {
      const schema = toolSchema(tool);
      const issues = [];
      const input = {};
      if (!schema) issues.push(`tool ${tool} not found by deepline describe`);
      for (const [p, v] of Object.entries(given)) {
        if (v === undefined) continue;
        if (schema && !schema.inputs[p]) {
          issues.push(`dropped param ${p} (not in ${tool} schema)`);
          continue;
        }
        input[p] = v;
      }
      for (const [p, v] of Object.entries(schema?.inputs || {}))
        if (v.required && input[p] === undefined)
          issues.push(`missing required ${p}`);
      return {
        schema,
        issues,
        input,
        req: Object.entries(schema?.inputs || {})
          .filter(([, v]) => v.required)
          .map(([p]) => p),
      };
    };
    // A two-step spec (`resolve`) first finds the vendor's entity id, then calls the tool on it.
    const resolve = (spec) => {
      const main = checkTool(spec.tool, spec.input);
      const pre = spec.resolve && {
        ...spec.resolve,
        ...checkTool(spec.resolve.tool, spec.resolve.input),
      };
      return {
        ...spec,
        ...main,
        pre,
        issues: [...(pre?.issues || []), ...main.issues],
        sig: `${pre ? `${pre.tool} ${obj(pre.input)} -> ` : ''}${spec.tool} ${obj(main.input)}`,
      };
    };
    // A substitute pool takes the first provider this table does not already call with this input, so a waterfall
    // over vendors Deepline lacks still tries distinct providers. When every option is taken, reuse that column's
    // result instead of paying again for the same answer.
    const options = candidates.map(resolve);
    // Substitutes skip providers this table already runs as a Clay vendor, so they add a provider instead of taking one.
    // Preference: a provider new to this table, then one not run as a Clay vendor, then any unused call.
    const fresh = (o) =>
      !calls[o.sig] && !tableVendors.has(norm(providerOf(o.tool)));
    // One Clay vendor maps to one provider per table (every Enrichley validator becomes the same validator).
    const vendorKey = `${rec.clayVendor} ${key}`;
    const spec =
      options.length === 1
        ? options[0]
        : (options.find((o) => o.tool === chosen[vendorKey]) ??
          options.find((o) => fresh(o) && !picked.has(providerOf(o.tool))) ??
          options.find(fresh) ??
          options.find((o) => !calls[o.sig]) ??
          options[0]);
    if (options.length > 1) {
      picked.add(providerOf(spec.tool));
      chosen[vendorKey] ??= spec.tool;
    }
    const reuse = calls[spec.sig];
    const { schema, issues, input, pre } = spec;
    const provider = providerOf(spec.tool);
    const sameCapability = SAME_CAPABILITY[rec.clayVendor] === provider;
    report.push({
      ...rec,
      kind: 'action',
      actionKey: key,
      tool: spec.tool,
      ...(pre && { resolveTool: pre.tool }),
      provider,
      ...(sameCapability
        ? {
            sameCapability: `Clay runs this as a ${rec.clayVendor} search; Deepline runs the same search on ${provider}.`,
          }
        : !sameVendor(rec.clayVendor, provider) && {
            substitute: `Clay ran this on ${rec.clayVendor}; Deepline has no ${rec.clayVendor} tool, so it uses ${provider}.`,
          }),
      ...(reuse && { reuses: reuse.column }),
      deeplineKey: deeplineKeyOf(schema),
      ...(schema?.byok?.setupUrl && { setupUrl: schema.byok.setupUrl }),
      status: issues.length ? 'needs_review' : 'mapped',
      ...(spec.note && { note: spec.note }),
      ...(issues.length && { issues }),
    });
    const exec = (id, tool, inp, desc) =>
      `(await ctx.tools.execute({\n            staleAfterSeconds: 0,\n            id: ${id},\n            tool: ${JSON.stringify(tool)},\n            input: ${inp},\n            description: ${JSON.stringify(desc)},\n          })).toolResponse`;
    // Clay skips a column whose required input is empty; so does the play, instead of sending an invalid call.
    const req = spec.req;
    let body;
    let callIf;
    if (pre) {
      // Step 1 finds the id (gated by the Clay run condition and its own inputs); step 2 runs only when it found one.
      const kId = JSON.stringify(`${a}:id`);
      const preReq = [...new Set([...pre.req, ...pre.required])];
      mod.IN.push(
        `  // ${c.name} (Clay ${key} -> ${pre.tool}, then ${spec.tool})\n  ${kId}: ${fnOf(`/** @type {any} */ (${obj(pre.input)})`)},\n  ${k}: (row, found) => ((id) => /** @type {any} */ (${obj(input)}))(__clay.entityId(found)),`,
      );
      if (gate) mod.IF.pop();
      mod.IF.push(
        `  ${kId}: ${fnOf(`${gate ? `Boolean(${gate}) && ` : ''}__clay.hasRequired(IN[${kId}](row), ${JSON.stringify(preReq)})`)},\n  ${k}: (row, found) => __clay.hasRequired(IN[${k}](row, found), ${JSON.stringify(req)}),`,
      );
      const found = exec(
        kId,
        pre.tool,
        `IN[${kId}](row)`,
        `${c.name} (${providerOf(pre.tool)} id)`,
      );
      const call = exec(k, spec.tool, `IN[${k}](row, found)`, c.name);
      body = `{\n          ${reuse ? `if (row[${JSON.stringify(reuse.alias)}] != null) return row[${JSON.stringify(reuse.alias)}];\n          ` : ''}const found = ${found};\n          return IF[${k}](row, found) ? ${call} : undefined;\n        }`;
      callIf = `, { runIf: (row: any) => IF[${kId}](row) }`;
    } else {
      mod.IN.push(
        `  // ${c.name} (Clay ${key} -> ${spec.tool})\n  ${k}: ${fnOf(`/** @type {any} */ (${obj(input)})`)},`,
      );
      // `out` shapes the tool response into the Clay result (F holds it, beside the formulas).
      if (spec.out)
        mod.F.push(
          `  // ${c.name}: tool response -> Clay ${key} result\n  ${k}: (r) => __clay.${spec.out}(r),`,
        );
      const call = exec(k, spec.tool, `IN[${k}](row)`, c.name);
      const shaped = spec.out ? `F[${k}](${call})` : call;
      body = reuse
        ? `row[${JSON.stringify(reuse.alias)}] ??\n          ${shaped}`
        : shaped;
      if (req.length) {
        if (gate) mod.IF.pop();
        mod.IF.push(
          `  ${k}: ${fnOf(`${gate ? `Boolean(${gate}) && ` : ''}__clay.hasRequired(IN[${k}](row), ${JSON.stringify(req)})`)},`,
        );
      }
      callIf =
        gate || req.length ? `, { runIf: (row: any) => IF[${k}](row) }` : '';
    }
    steps.push(
      `      // Clay ${key}${spec.note ? `: ${spec.note}` : ''}${reuse ? ` (same call as ${JSON.stringify(reuse.column)}: reuses its result)` : ''}\n      .withColumn(\n        ${k},\n        async (row: any, ctx) =>\n          ${body}${callIf}\n      )`,
    );
    if (!reuse) calls[spec.sig] = { column: c.name, alias: a };
  }
  const recOf = Object.fromEntries(report.map((r) => [r.columnId, r]));
  for (const r of report.filter((x) => x.kind === 'waterfall')) {
    // A step returns its last-referenced provider column (`... ? ({{finder}} && {{finder}}?.email) : ''`); the
    // earlier references are the validators and previous steps it checks first.
    const call = (x) => ({
      column: x.column,
      clayAction: x.actionKey,
      clayVendor: x.clayVendor,
      clayKey: x.clayKey,
      tool: x.tool ?? null,
      provider: x.provider ?? null,
      sameVendor: x.tool ? !x.substitute && !x.sameCapability : false,
      ...(x.sameCapability && { sameCapability: true }),
      ...(x.reuses && { reuses: x.reuses }),
      gated: Boolean(byId[x.columnId]?.settings?.conditionalRunFormulaText),
      status: x.status,
    });
    r.steps = r.stepColumns.map((ids, i) => {
      const recs = [...new Set(ids)].map((id) => recOf[id]).filter(Boolean);
      const last = recOf[ids[ids.length - 1]];
      return {
        step: i + 1,
        ...(last && { returns: call(last) }),
        calls: recs.map(call),
      };
    });
    delete r.stepColumns;
    const seen = {};
    for (const st of r.steps)
      if (st.returns?.provider && !st.returns.reuses)
        seen[st.returns.provider] = (seen[st.returns.provider] || 0) + 1;
    const repeated = Object.keys(seen).filter((p) => seen[p] > 1);
    if (repeated.length)
      r.note = `Deepline has fewer distinct providers than this Clay waterfall: ${repeated.join(', ')} serve more than one step (with different inputs).`;
  }
  const name = `clay-${snake(t.name).slice(0, 24)}-${t.id.slice(-6)}`;
  const body = (list) => hideSpecifiers(list.join('\n'));
  // @ts-nocheck: these are Clay's own JS formulas; `parity` verifies them against Clay cells instead of TypeScript.
  const js = `// @ts-nocheck
// Generated by clay-to-deepline.mjs: Clay-authored expressions for table ${t.id}. Verified by \`parity\`, not tsc.
import { __clay, moment, _, Clay } from './clay-runtime.js';

export const F = {
${body(mod.F)}
};
export const IN = {
${body(mod.IN)}
};
export const IF = {
${body(mod.IF)}
};
`;
  const src = `import { definePlay } from 'deepline';
import { F, IN, IF } from './${name}.clay.js';

// Generated by clay-to-deepline.mjs from Clay table ${t.id} (${JSON.stringify(t.name)}).
// Seed CSV columns (Clay inputs, one per basic/source column): ${seed.join(', ') || '(none)'}
export default definePlay(
  ${JSON.stringify(name)},
  async (ctx, input: { csv: string${[...lookups].map((id) => `; lookup_${id}: string`).join('')} }) => {
    const seed = await ctx.csv<Record<string, any>>(input.csv);${
      lookups.size
        ? `
    // Cross-table lookups: each target table as a CSV keyed by Clay column name, in creation order (Clay's CSV export).
    const lookups: Record<string, Record<string, any>[]> = {
${[...lookups].map((id) => `      ${JSON.stringify(id)}: await (await ctx.csv<Record<string, any>>(input.lookup_${id})).materialize(),`).join('\n')}
    };`
        : ''
    }
    const rows = await ctx
      .dataset('rows', seed)
${steps.join('\n') || '      // no computed columns'}
      .run({ description: ${JSON.stringify(`Clay table ${t.name}`)} });
    return { rows };
  },
  { compatibility: { authoringContract: 'explicit-freshness' }, description: ${JSON.stringify(`Migrated from Clay: ${t.name}`)} },
);
`;
  return { name, src, js, report, seed, alias };
}

function compileWorkspace() {
  const inv = readJson(`${dir}/inventory.json`);
  const cache = `${dir}/describe`;
  const schemas = {};
  const toolSchema = (tool) =>
    tool in schemas
      ? schemas[tool]
      : (schemas[tool] = describeTool(tool, cache));
  fs.mkdirSync(`${dir}/plays`, { recursive: true });
  fs.mkdirSync(`${dir}/seeds`, { recursive: true });
  fs.writeFileSync(
    `${dir}/plays/clay-runtime.js`,
    `// @ts-nocheck\n// Generated by clay-to-deepline.mjs: Clay formula semantics shared by every migrated play.\n${RUNTIME}`,
  );
  const accounts = fs.existsSync(`${dir}/app-accounts.json`)
    ? readJson(`${dir}/app-accounts.json`)
    : {};
  const providersPath = `${cache}/_providers.json`;
  if (!fs.existsSync(providersPath))
    writeJson(
      providersPath,
      JSON.parse(
        execFileSync('deepline', ['providers', 'list', '--json'], {
          encoding: 'utf8',
        }),
      ).providers.map((p) => p.provider),
    );
  const providers = readJson(providersPath).sort((x, y) => y.length - x.length);
  const providerOf = (tool) =>
    providers.find(
      (p) => tool.startsWith(`${p.replace(/-/g, '_')}_`) || tool === p,
    ) ?? tool.split('_')[0];
  const all = [];
  const tables = [];
  for (const t of inv.tables) {
    const cols = readJson(`${dir}/columns/${t.id}.json`).data;
    const columnsOf = (id) =>
      fs.existsSync(`${dir}/columns/${id}.json`)
        ? readJson(`${dir}/columns/${id}.json`).data
        : null;
    const { name, src, js, report, seed, alias } = compileTable(
      t,
      cols,
      toolSchema,
      columnsOf,
      { accounts, providerOf },
    );
    fs.writeFileSync(`${dir}/plays/${name}.play.ts`, src);
    fs.writeFileSync(`${dir}/plays/${name}.clay.js`, js);
    // Seed CSV from the exported rows, so the play can be piloted on real Clay inputs.
    const rowDir = `${dir}/rows/${t.id}`;
    const rows = fs.existsSync(rowDir)
      ? fs.readdirSync(rowDir).map((f) => readJson(`${rowDir}/${f}`))
      : [];
    const seedIds = cols.filter((c) => seed.includes(alias[c.id]));
    const cell = (v) => {
      const s =
        v === undefined || v === null
          ? ''
          : typeof v === 'object'
            ? JSON.stringify(v)
            : String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      seedIds.map((c) => cell(alias[c.id])).join(','),
      ...rows.map((r) =>
        seedIds.map((c) => cell(clayCellRef(r.cells[c.id], c))).join(','),
      ),
    ];
    if (seedIds.length)
      fs.writeFileSync(`${dir}/seeds/${name}.csv`, lines.join('\n') + '\n');
    tables.push({
      table: t.name,
      tableId: t.id,
      play: `plays/${name}.play.ts`,
      module: `plays/${name}.clay.js`,
      seed: seedIds.length ? `seeds/${name}.csv` : null,
      seedRows: rows.length,
    });
    all.push(...report);
  }
  // Functions: `clay functions get` returns an XML schema, not column settings; inventory them for a reusable-play port.
  const functions = (inv.functions || []).map((f) => {
    const p = `${dir}/functions/${f.id}.json`;
    const s = fs.existsSync(p) ? readJson(p).schema || '' : '';
    const inputs = [
      ...new Set(
        [...s.matchAll(/\{\{Function inputs\}\}\?\.\["([^"\]]+)"\]/g)].map(
          (m) => m[1],
        ),
      ),
    ];
    const actions = [...s.matchAll(/<action name="([^"]+)"/g)].map((m) => m[1]);
    return {
      function: f.name,
      id: f.id,
      inputs,
      actions,
      status: 'needs_review',
      note: 'Port as a reusable play with input contract = inputs; actions are named by display name, map each with deepline search.',
    };
  });
  const count = (k) =>
    all.reduce((m, r) => ((m[r[k]] = (m[r[k]] || 0) + 1), m), {});
  const summary = {
    tables: tables.length,
    columns: all.length,
    byKind: count('kind'),
    byStatus: count('status'),
    functions: functions.length,
    workflows: (inv.workflows || []).length,
  };
  // Keys: one row per Deepline provider. `required` providers fail until connected; an `optional` provider runs on
  // the Deepline balance unless the user connects their own key (do so when they used their own key in Clay).
  const keys = {};
  for (const r of all.filter((x) => x.tool)) {
    const k = (keys[r.provider] ??= {
      provider: r.provider,
      deeplineKey: r.deeplineKey,
      setupUrl: r.setupUrl,
      clayVendors: new Set(),
      clayKeys: new Set(),
      columns: 0,
      tools: new Set(),
    });
    k.columns++;
    k.tools.add(r.tool);
    if (r.resolveTool) k.tools.add(r.resolveTool);
    k.clayVendors.add(r.clayVendor);
    // Only a same-vendor column can reuse the user's Clay key; a substitute or same-capability vendor needs its own decision.
    if (!r.substitute && !r.sameCapability) k.clayKeys.add(r.clayKey);
  }
  const keyRows = Object.values(keys)
    .map((k) => ({
      ...k,
      clayVendors: [...k.clayVendors],
      clayKeys: [...k.clayKeys],
      tools: [...k.tools],
      connect: `deepline tools connect ${k.provider}`,
      action:
        k.deeplineKey === 'required'
          ? 'connect (required: no Deepline-managed access)'
          : k.deeplineKey === 'optional' && k.clayKeys.has('own')
            ? 'connect your own key (you used one in Clay)'
            : k.deeplineKey === 'optional'
              ? 'optional: runs on your Deepline balance until you connect a key'
              : 'none: Deepline-managed only',
    }))
    .sort((x, y) => x.action.localeCompare(y.action) || y.columns - x.columns);
  writeJson(`${dir}/keys.json`, keyRows);
  const waterfalls = all.filter((x) => x.kind === 'waterfall');
  summary.waterfalls = {
    columns: waterfalls.length,
    steps: waterfalls.reduce((n, w) => n + w.steps.length, 0),
    calls: 0,
    sameVendor: 0,
    sameCapability: 0,
    substitute: 0,
    reused: 0,
  };
  for (const c of new Map(
    waterfalls
      .flatMap((w) =>
        w.steps.flatMap((st) =>
          st.calls.map((c) => [`${w.tableId} ${c.column}`, c]),
        ),
      )
      .filter(([, c]) => c.tool),
  ).values()) {
    summary.waterfalls.calls++;
    summary.waterfalls[
      c.reuses
        ? 'reused'
        : c.sameVendor
          ? 'sameVendor'
          : c.sameCapability
            ? 'sameCapability'
            : 'substitute'
    ]++;
  }
  summary.keys = {
    required: keyRows
      .filter((k) => k.deeplineKey === 'required')
      .map((k) => k.provider),
    connectOwn: keyRows
      .filter((k) => k.action.startsWith('connect your own'))
      .map((k) => k.provider),
  };
  writeJson(`${dir}/migration-report.json`, {
    summary,
    tables,
    columns: all,
    functions,
  });
  console.log(JSON.stringify(summary));
}

// ---------------------------------------------------------------- sample (paid only when you run it)
// One column and everything it reads, as its own play plus an N-row seed: pilot a waterfall without the table's
// CRM writes or unrelated paid columns. `deepline run` it with --max-usd.
function sampleColumn() {
  const [tableId, column] = [opt('table'), opt('column')];
  const n = Number(opt('rows', '3'));
  if (!tableId || !column)
    throw new Error(
      'sample needs --table <tableId> --column "<Clay column name>"',
    );
  const inv = readJson(`${dir}/inventory.json`);
  const t = inv.tables.find((x) => x.id === tableId);
  const cols = readJson(`${dir}/columns/${tableId}.json`).data;
  const byId = Object.fromEntries(cols.map((c) => [c.id, c]));
  const target = cols.find((c) => c.name === column || c.id === column);
  if (!t || !target) throw new Error(`no column ${column} in table ${tableId}`);
  const keep = new Set();
  const visit = (c) => {
    if (!c || keep.has(c.id)) return;
    keep.add(c.id);
    formulasOf(c.settings)
      .flatMap(refsOf)
      .forEach((id) => visit(byId[id]));
  };
  visit(target);
  const sub = cols.filter((c) => keep.has(c.id));
  const cache = `${dir}/describe`;
  const schemas = {};
  const providers = readJson(`${cache}/_providers.json`).sort(
    (x, y) => y.length - x.length,
  );
  const providerOf = (tool) =>
    providers.find(
      (p) => tool.startsWith(`${p.replace(/-/g, '_')}_`) || tool === p,
    ) ?? tool.split('_')[0];
  const accounts = fs.existsSync(`${dir}/app-accounts.json`)
    ? readJson(`${dir}/app-accounts.json`)
    : {};
  const c = compileTable(
    t,
    sub,
    (tool) =>
      tool in schemas
        ? schemas[tool]
        : (schemas[tool] = describeTool(tool, cache)),
    () => null,
    { accounts, providerOf },
  );
  const { report: rep, seed, alias } = c;
  const name = `${c.name}-${snake(target.name).slice(0, 16)}-sample`;
  fs.writeFileSync(
    `${dir}/plays/${name}.play.ts`,
    c.src.replaceAll(c.name, name),
  );
  fs.writeFileSync(`${dir}/plays/${name}.clay.js`, c.js);
  // Seed rows are the exported Clay rows, so the sample runs on the same inputs parity used.
  const rowDir = `${dir}/rows/${tableId}`;
  const chosen = opt('row-ids')
    ? opt('row-ids').split(',')
    : fs
        .readdirSync(rowDir)
        .slice(0, n)
        .map((f) => f.replace(/\.json$/, ''));
  const seedCols = sub.filter((c) => seed.includes(alias[c.id]));
  const cell = (v) => {
    const x =
      v === undefined || v === null
        ? ''
        : typeof v === 'object'
          ? JSON.stringify(v)
          : String(v);
    return /[",\n\r]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x;
  };
  const lines = [
    seedCols.map((c) => alias[c.id]).join(','),
    ...chosen.map((id) => {
      const r = readJson(`${rowDir}/${id}.json`);
      return seedCols.map((c) => cell(clayCellRef(r.cells[c.id], c))).join(',');
    }),
  ];
  fs.writeFileSync(`${dir}/seeds/${name}.csv`, lines.join('\n') + '\n');
  writeJson(`${dir}/samples/${name}.json`, {
    table: t.name,
    tableId,
    column: target.name,
    rows: chosen,
    play: `plays/${name}.play.ts`,
    seed: `seeds/${name}.csv`,
    columns: rep.map((x) => ({
      column: x.column,
      kind: x.kind,
      tool: x.tool,
      provider: x.provider,
      substitute: x.substitute,
      status: x.status,
    })),
  });
  console.log(
    JSON.stringify({
      play: `${dir}/plays/${name}.play.ts`,
      seed: `${dir}/seeds/${name}.csv`,
      rows: chosen.length,
      columns: rep.length,
      tools: rep.filter((x) => x.tool).map((x) => x.tool),
      run: `deepline run ${dir}/plays/${name}.play.ts --input '{"csv":"${dir}/seeds/${name}.csv"}' --max-usd <cap>`,
    }),
  );
}

// ---------------------------------------------------------------- parity (free, local)
// Imports the generated <play>.clay.js modules, so this tests the code the plays run. Run `compile` first.
async function parity() {
  const inv = readJson(`${dir}/inventory.json`);
  const report = readJson(`${dir}/migration-report.json`);
  const abs = (p) => 'file://' + path.resolve(dir, p);
  const { __clay: rt } = await import(abs('plays/clay-runtime.js'));
  const NOW = /moment\(\s*\)|new Date\(\s*\)|Date\.now\(/;
  const cellsCsv = ['table_id,row_id,column_id,column,verdict,expected,actual'];
  const columns = [];
  const csv = (v) => {
    const s = v === undefined || v === null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  for (const t of inv.tables) {
    const cols = readJson(`${dir}/columns/${t.id}.json`).data;
    const byId = Object.fromEntries(cols.map((c) => [c.id, c]));
    const rowDir = `${dir}/rows/${t.id}`;
    const rows = fs.existsSync(rowDir)
      ? fs.readdirSync(rowDir).map((f) => readJson(`${rowDir}/${f}`))
      : [];
    const entry = report.tables.find((x) => x.tableId === t.id);
    const { F } = await import(abs(entry.module));
    const aliasOf = Object.fromEntries(
      report.columns
        .filter((x) => x.tableId === t.id)
        .map((x) => [x.columnId, x.alias]),
    );
    // A play row holds each column under its alias; build it from Clay's own cells so every formula is tested in isolation.
    const asRow = (r) =>
      Object.fromEntries(
        cols.map((x) => [aliasOf[x.id], clayCellRef(r.cells[x.id], x)]),
      );
    for (const c of cols) {
      const f = c.settings?.formulaText || waterfallOf(c.settings).join('\n');
      if (c.type !== 'basic' || !f) continue;
      const type = c.settings.dataTypeSettings?.type ?? 'text';
      const refs = refsOf(f);
      const dangling = refs.some((id) => !byId[id]);
      const fn = F[aliasOf[c.id]];
      const st = {
        table: t.name,
        tableId: t.id,
        column: c.name,
        columnId: c.id,
        timeDependent: NOW.test(f),
        rows: 0,
        match: 0,
        mismatch: 0,
        clay_not_evaluated: 0,
        clay_stale_input: 0,
        dangling_ref: 0,
        clay_error: 0,
        examples: [],
      };
      for (const r of rows) {
        const got = r.cells[c.id];
        if (
          got &&
          [
            'running',
            'queued',
            'retry',
            'rate_limited',
            'awaiting_callback',
          ].includes(got.status)
        )
          continue;
        st.rows++;
        let actual, err;
        try {
          actual = fn ? fn(asRow(r)) : null;
          if (!fn) err = 'not compiled';
        } catch (e) {
          err = e.message;
          actual = null;
        }
        const expected =
          got?.status === 'success' ? rt.out(got.value, type) : null;
        let verdict;
        if (dangling)
          verdict = 'dangling_ref'; // references a deleted Clay column: Clay kept an old value we cannot reproduce
        else if (!got || got.status === 'empty')
          verdict = actual === null ? 'match' : 'clay_not_evaluated'; // Clay never computed this cell
        else if (got.status === 'error')
          verdict = actual === null || err ? 'clay_error' : 'mismatch';
        // "now" formulas: same emptiness, value is evaluation time
        else if (st.timeDependent)
          verdict =
            (expected === null) === (actual === null) ? 'match' : 'mismatch';
        else if (expected === actual) verdict = 'match';
        else
          verdict = refs.some((id) => {
            const x = r.cells[id];
            return !x || x.status === 'empty' || x.isStale;
          })
            ? 'clay_stale_input'
            : 'mismatch'; // an input changed after Clay computed this cell
        st[verdict === 'match' ? 'match' : verdict]++;
        if (verdict !== 'match' && st.examples.length < 3)
          st.examples.push({
            rowId: r.id,
            verdict,
            expected,
            actual,
            ...(err && { err }),
          });
        cellsCsv.push(
          [t.id, r.id, c.id, c.name, verdict, expected, actual]
            .map(csv)
            .join(','),
        );
      }
      columns.push(st);
    }
  }
  // Cross-table lookups: rerun each lookup against the target table's sampled rows. A record Clay found that is not
  // in the sample cannot be checked (not_in_sample); everything else must match Clay exactly.
  const lookupStats = {
    cells: 0,
    match: 0,
    mismatch: 0,
    not_in_sample: 0,
    clay_stale: 0,
    target_changed_later: 0,
    examples: [],
  };
  const sampleOf = {};
  const asNamedRows = (tid) =>
    (sampleOf[tid] ??= (() => {
      const tcols = fs.existsSync(`${dir}/columns/${tid}.json`)
        ? readJson(`${dir}/columns/${tid}.json`).data
        : [];
      const rd = `${dir}/rows/${tid}`;
      // Clay returns the earliest-created match, so order the sample by Created At (export the CSV in that order too).
      return (fs.existsSync(rd) ? fs.readdirSync(rd) : [])
        .map((f) => {
          const cells = readJson(`${rd}/${f}`).cells;
          return Object.fromEntries(
            tcols.map((x) => [x.name, cells[x.id]?.value ?? null]),
          );
        })
        .sort((a, b) =>
          String(a['Created At'] ?? '').localeCompare(
            String(b['Created At'] ?? ''),
          ),
        );
    })());
  const same = (a, b) =>
    Object.keys(a).every((k) => String(a[k]) === String(b?.[k]));
  for (const col of report.columns.filter((x) => x.kind === 'lookup')) {
    const entry = report.tables.find((x) => x.tableId === col.tableId);
    const { F, IF } = await import(abs(entry.module));
    const cols = readJson(`${dir}/columns/${col.tableId}.json`).data;
    const aliasOf = Object.fromEntries(
      report.columns
        .filter((x) => x.tableId === col.tableId)
        .map((x) => [x.columnId, x.alias]),
    );
    const target = asNamedRows(col.lookupTable);
    const rd = `${dir}/rows/${col.tableId}`;
    for (const f of fs.existsSync(rd) ? fs.readdirSync(rd) : []) {
      const r = readJson(`${rd}/${f}`);
      const got = r.cells[col.columnId];
      if (!got || got.status !== 'success') continue;
      const clayRecs = got.fields?.record
        ? [got.fields.record]
        : got.fields?.records || [];
      const row = Object.fromEntries(
        cols.map((x) => [aliasOf[x.id], clayCellRef(r.cells[x.id], x)]),
      );
      const ran = !IF[col.alias] || IF[col.alias](row);
      const ours = ran
        ? F[col.alias](row, { [col.lookupTable]: target })
        : undefined;
      const ourRecs = ours?.record ? [ours.record] : ours?.records || [];
      let verdict;
      const srcCreated = String(r.cells.f_created_at?.value ?? '');
      if (clayRecs.some((R) => !target.some((t) => same(R, t))))
        verdict = 'not_in_sample';
      else if (
        clayRecs.length === ourRecs.length &&
        clayRecs.every((R, i) => same(R, ourRecs[i]))
      )
        verdict = 'match';
      else if (got.isStale)
        verdict = 'clay_stale'; // Clay marks this cell stale: an input changed after it ran
      // Clay does not re-run a lookup when the target table changes: the matching target row, or the target column
      // itself, is newer than this row.
      else if (
        !clayRecs.length &&
        srcCreated &&
        (String(col.lookupColumnUpdatedAt ?? '') > srcCreated ||
          ourRecs.every((t) => String(t['Created At'] ?? '') > srcCreated))
      )
        verdict = 'target_changed_later';
      else verdict = 'mismatch';
      lookupStats.cells++;
      lookupStats[verdict]++;
      if (verdict === 'mismatch' && lookupStats.examples.length < 20)
        lookupStats.examples.push({
          column: col.column,
          rowId: r.id,
          clay: clayRecs.length,
          ours: ourRecs.length,
        });
      cellsCsv.push(
        [
          col.tableId,
          r.id,
          col.columnId,
          col.column,
          `lookup_${verdict}`,
          clayRecs.length,
          ourRecs.length,
        ]
          .map(csv)
          .join(','),
      );
    }
  }
  fs.writeFileSync(`${dir}/parity-cells.csv`, cellsCsv.join('\n') + '\n');
  writeJson(`${dir}/parity-columns.json`, columns);
  const sum = (k) => columns.reduce((n, s) => n + s[k], 0);
  const tested = columns.filter((s) => s.rows);
  const summary = {
    formulaColumns: columns.length,
    columnsWithRows: tested.length,
    columnsAllMatch: tested.filter((s) => s.match === s.rows).length,
    cells: sum('rows'),
    match: sum('match'),
    mismatch: sum('mismatch'),
    clay_not_evaluated: sum('clay_not_evaluated'),
    clay_stale_input: sum('clay_stale_input'),
    dangling_ref: sum('dangling_ref'),
    clay_error: sum('clay_error'),
  };
  summary.parityOnEvaluatedCells = `${summary.match}/${summary.match + summary.mismatch}`;
  summary.lookups = lookupStats;
  console.log(JSON.stringify(summary));
  if (summary.mismatch || lookupStats.mismatch) process.exitCode = 1;
}

// ---------------------------------------------------------------- check (free)
async function checkAll() {
  const files = fs
    .readdirSync(`${dir}/plays`)
    .filter((f) => f.endsWith('.play.ts'));
  const results = await pool(files, 4, async (f) => {
    const r = await run('deepline', [
      'plays',
      'check',
      `${dir}/plays/${f}`,
      '--json',
    ]);
    let issues = [];
    try {
      const d = JSON.parse(r.out);
      issues = (d.issues || [])
        .filter((i) => i.severity === 'error')
        .map((i) => i.message);
      return { play: f, valid: d.valid === true, errors: issues };
    } catch {
      return { play: f, valid: false, errors: [(r.out + r.err).slice(0, 500)] };
    }
  });
  writeJson(`${dir}/check-results.json`, results);
  console.log(
    JSON.stringify({
      plays: results.length,
      valid: results.filter((r) => r.valid).length,
      invalid: results.filter((r) => !r.valid).length,
    }),
  );
}

// ---------------------------------------------------------------- selftest (no Clay or Deepline access)
// Each assertion is a Clay behavior observed on a real workspace's cells.
// ---------------------------------------------------------------- import (local table JSON -> export dir)
// `import <dir> <extract.json | folder> ...` writes the same files `export` writes, so compile, parity,
// check and cost run unchanged on a browser export. Read-only; no Clay or Deepline call.
const positional = () =>
  rest.filter(
    (a, i) => !a.startsWith('--') && !(i > 0 && rest[i - 1].startsWith('--')),
  );
const BULK_STATUS = (s) => {
  const v = String(s ?? '').toLowerCase();
  if (!v) return null;
  if (v.includes('error') || v === 'failed') return 'error';
  if (v.includes('success') || v === 'ok' || v === 'completed')
    return 'success';
  if (v.includes('queue') || v.includes('running') || v.includes('pending'))
    return 'running';
  return v === 'empty' ? 'empty' : null;
};
// One extract cell (flat value, {value}, or a local cell with metadata) -> the CLI cell shape.
function cellFromExtract(raw) {
  const isCell =
    raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    ('value' in raw || 'metadata' in raw || 'status' in raw);
  const value = isCell ? raw.value : raw;
  const empty = value === undefined || value === null || value === '';
  const status =
    (isCell && (raw.status || BULK_STATUS(raw.metadata?.status))) ||
    (empty ? 'empty' : 'success');
  const cell = { status };
  if (status === 'error')
    cell.error = raw?.metadata?.error ?? raw?.error ?? undefined;
  if (status === 'success' || status === 'empty') {
    cell.value = empty ? null : value;
    cell.fields =
      value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : null;
  }
  if (isCell && raw.metadata) cell.metadata = raw.metadata;
  return cell;
}
function columnFromExtract(f) {
  const ts = f.typeSettings || {};
  if (f.type === 'source')
    return {
      type: 'source',
      id: f.id,
      name: f.name,
      sources: (ts.sourceIds || []).map((id) => ({
        id,
        name: f.name,
        numSourceRecords: null,
        sourceType: ts.taggedSourceType || 'unknown',
      })),
    };
  if (f.type === 'action')
    return {
      type: 'action',
      id: f.id,
      name: f.name,
      settings: {
        type: 'action',
        ...ts,
        actionKey: ts.actionKey || f.actionType,
      },
    };
  const formula = f.type === 'formula' || ts.formulaText;
  return {
    type: 'basic',
    id: f.id,
    name: f.name,
    settings: {
      type: 'basic',
      dataTypeSettings: ts.dataTypeSettings || {
        type: f.type === 'formula' ? 'text' : f.type || 'text',
      },
      ...ts,
      ...(formula ? { formulaType: ts.formulaType || 'text' } : {}),
    },
  };
}
function rowsFromExtract(ext) {
  const bulk = ext.bulkFetchRecords?.results || ext.bulkFetchRecords || [];
  const src =
    Array.isArray(bulk) && bulk.length ? bulk : ext.exampleRecords || [];
  return src.map((r, i) => {
    const cells =
      r.cells && typeof r.cells === 'object'
        ? r.cells
        : Object.fromEntries(
            Object.entries(r).filter(([k]) => k.startsWith('f_')),
          );
    return {
      id: r.id || `r_import_${i}`,
      cells: Object.fromEntries(
        Object.entries(cells).map(([k, v]) => [k, cellFromExtract(v)]),
      ),
    };
  });
}
function importExtracts() {
  const files = positional().flatMap((p) =>
    fs.statSync(p).isDirectory()
      ? fs
          .readdirSync(p)
          .filter((f) => f.endsWith('.json'))
          .map((f) => path.join(p, f))
      : [p],
  );
  if (!files.length)
    throw new Error(
      'import needs one or more extract JSON files or a folder of them',
    );
  const invPath = `${dir}/inventory.json`;
  const inv = fs.existsSync(invPath)
    ? readJson(invPath)
    : {
        workspace: {},
        workbooks: [],
        tables: [],
        workflows: [],
        functions: [],
        exportedAt: new Date().toISOString(),
      };
  const out = [];
  for (const file of files) {
    const ext = readJson(file);
    const t = ext.table || {};
    const id = t.id || ext._meta?.tableId;
    if (!id || !Array.isArray(ext.fields)) {
      out.push({
        file,
        skipped: 'not a Clay extract (needs table.id and fields[])',
      });
      continue;
    }
    const rows = rowsFromExtract(ext);
    for (const key of [id, ...rows.map((row) => row.id)]) {
      if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(key))
        throw new Error('Invalid table or row ID in the local export.');
    }
    writeJson(`${dir}/columns/${id}.json`, {
      data: ext.fields.map(columnFromExtract),
    });
    for (const r of rows)
      writeJson(`${dir}/rows/${id}/${r.id}.json`, {
        workspace: t.workspaceId,
        id: r.id,
        cells: r.cells,
      });
    if (!inv.tables.some((x) => x.id === id))
      inv.tables.push({ id, name: t.name || id, workbookId: t.workbookId });
    if (t.workspaceId && !inv.workspace?.id)
      inv.workspace = { id: t.workspaceId, name: `workspace ${t.workspaceId}` };
    const actionCells = rows
      .flatMap((r) =>
        ext.fields.filter((f) => f.type === 'action').map((f) => r.cells[f.id]),
      )
      .filter((c) => c && c.status === 'success');
    out.push({
      file,
      tableId: id,
      table: t.name,
      columns: ext.fields.length,
      rows: rows.length,
      // Some exports keep display values without structured `fields`, for most actions. Parity of formulas that read them is weaker.
      warnings: [
        ...(rows.length
          ? []
          : [
              'no sample rows: parity and cost have nothing to read (config-inferred, unvalidated)',
            ]),
        ...(actionCells.length && actionCells.every((c) => !c.fields)
          ? [
              'action cells have no structured fields: formulas that read them cannot be proven',
            ]
          : []),
      ],
    });
  }
  if (!out.some((item) => item.tableId))
    throw new Error(
      'No compatible tables imported. Expected table.id and fields[].',
    );
  writeJson(invPath, inv);
  if (!fs.existsSync(`${dir}/app-accounts.json`))
    writeJson(`${dir}/app-accounts.json`, {});
  console.log(
    JSON.stringify(
      { imported: out.filter((o) => o.tableId).length, files: out },
      null,
      1,
    ),
  );
}

// ---------------------------------------------------------------- cost (Clay run metadata vs Deepline price)
// Credit keys differ by source. In `metadata` the number is Clay's own record of the charge. In `fields` it is
// the vendor's response (LeadMagic `credits_consumed`, Datagma `creditBurn`): it is NOT what Clay billed.
const CREDIT_KEY =
  /^(credits?[_-]?(consumed|used|cost|burn|spent|charged)|credit[_-]?(burn|cost|used|consumed|spent)|creditsUsed|creditBurn)$/i;
function scanCredits(o, depth = 0) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || depth > 5) return null;
  for (const [k, v] of Object.entries(o)) {
    if (CREDIT_KEY.test(k)) {
      const n = Number(v);
      if (v !== '' && v !== null && Number.isFinite(n)) return n;
    } else if (v && typeof v === 'object') {
      const n = scanCredits(v, depth + 1);
      if (n !== null) return n;
    }
  }
  return null;
}
const creditsOf = (cell) => ({
  clay: scanCredits(cell?.metadata),
  vendor: scanCredits(cell?.fields),
});
// `deepline describe` prints "$0.034 per result (managed by Deepline)". CLIs and servers before
// dollar prices printed "0.34 Deepline credits / $0.034 per result (managed by Deepline)".
function parseDeeplineCost(text) {
  const m =
    /^(?:[\d.,]+\s+Deepline credits?\s*\/\s*)?\$([\d.,]+)\s*(per [a-z ]+?)?\s*(\(|$)/i.exec(
      String(text || '').trim(),
    );
  return m
    ? {
        usd: Number(m[1].replace(/,/g, '')),
        unit: (m[2] || 'per call').trim(),
      }
    : null;
}
const PRICING_URL =
  'https://code.deepline.com/api/public/gtm-data-pricing/clay-actions/export';
async function loadPricing(src) {
  try {
    const text = fs.existsSync(src || '')
      ? fs.readFileSync(src, 'utf8')
      : await (await fetch(src || PRICING_URL)).text();
    const d = JSON.parse(text);
    return {
      updatedAt: d.updatedAt,
      bySlug: new Map((d.records || []).map((r) => [r.action.claySlug, r])),
    };
  } catch (e) {
    console.error(
      `warning: Clay price catalog not loaded (${e.message}); pass --pricing <file>. Clay USD will be empty.`,
    );
    return { updatedAt: null, bySlug: new Map() };
  }
}
function clayRunPrice(rec, plan) {
  const p = rec?.currentPlan;
  if (plan === 'legacy')
    return rec?.legacyPlan
      ? {
          credits: rec.legacyPlan.credits,
          usd: rec.legacyPlan.usdPerRun,
          refund: false,
        }
      : null;
  if (!p) return null;
  const credits =
    (p.dataCredits || 0) + (p.actionCreditsApply ? p.actionCredits || 0 : 0);
  return {
    credits,
    usd: plan === 'launch' ? p.launchUsdPerRun : p.growthUsdPerRun,
    refund: !!p.refundOnSuccessfulNoData,
  };
}
// Plan type comes from billing.json (written by `export`). The CLI does not return the tier, so a tier needs --plan.
function resolvePlan(d = dir, flag = opt('plan')) {
  if (flag) return { plan: flag, planSource: '--plan flag' };
  const f = `${d}/billing.json`;
  if (fs.existsSync(f)) {
    const b = readJson(f);
    if (!b.actionExecutionPlan)
      return {
        plan: 'legacy',
        planSource: 'billing.json: no actionExecutionBalance (legacy plan)',
      };
    return {
      plan: 'growth',
      planSource:
        'billing.json: action-execution plan, tier unknown. Pass --plan launch|growth if known',
    };
  }
  return {
    plan: 'growth',
    planSource: 'default: no billing.json and no --plan',
  };
}
async function cost() {
  const { plan, planSource } = resolvePlan();
  const pricing = await loadPricing(opt('pricing'));
  const inv = readJson(`${dir}/inventory.json`);
  const reportPath = `${dir}/migration-report.json`;
  const toolOf = new Map(
    fs.existsSync(reportPath)
      ? readJson(reportPath)
          .columns.filter((c) => c.tool)
          .map((c) => [c.columnId, c.tool])
      : [],
  );
  if (!toolOf.size)
    console.error(
      'note: no migration-report.json. Run `compile` first to price the Deepline side.',
    );
  const cache = `${dir}/describe`;
  const rows = [];
  for (const t of inv.tables) {
    const colsPath = `${dir}/columns/${t.id}.json`;
    if (!fs.existsSync(colsPath)) continue;
    const cols = readJson(colsPath).data || [];
    const files = fs.existsSync(`${dir}/rows/${t.id}`)
      ? fs.readdirSync(`${dir}/rows/${t.id}`).filter((f) => f.endsWith('.json'))
      : [];
    const sample = files.map((f) => readJson(`${dir}/rows/${t.id}/${f}`));
    const total =
      cols
        .filter((c) => c.type === 'source')
        .flatMap((c) => c.sources || [])
        .reduce((n, s) => n + (s.numSourceRecords || 0), 0) || sample.length;
    for (const col of cols.filter((c) => c.type === 'action')) {
      const key = col.settings?.actionKey;
      const cells = sample.map((r) => r.cells?.[col.id]).filter(Boolean);
      const ok = cells.filter((c) => c.status === 'success');
      const clayObs = ok
        .map((c) => creditsOf(c).clay)
        .filter((n) => n !== null);
      const vendorObs = ok
        .map((c) => creditsOf(c).vendor)
        .filter((n) => n !== null);
      const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
      const price = clayRunPrice(pricing.bySlug.get(key), plan);
      const tool = toolOf.get(col.id);
      const dl = tool
        ? parseDeeplineCost(describeTool(tool, cache)?.cost)
        : null;
      // Clay metadata, when present, is the charge. Otherwise the catalog price per run. Either applies to every success cell.
      const claySource = clayObs.length
        ? 'metadata'
        : price
          ? 'catalog'
          : 'unpriced';
      const creditsPerRun = clayObs.length
        ? avg(clayObs)
        : (price?.credits ?? null);
      // USD per credit comes from the catalog (usd per run / credits per run).
      const usdPerCredit = price?.credits ? price.usd / price.credits : null;
      const clayUsdPerRow =
        creditsPerRun === null
          ? null
          : clayObs.length
            ? usdPerCredit === null
              ? null
              : (ok.length * creditsPerRun * usdPerCredit) /
                (sample.length || 1)
            : (ok.length * price.usd) / (sample.length || 1);
      const dlUsdPerRow = dl
        ? (ok.length * dl.usd) / (sample.length || 1)
        : null;
      rows.push({
        table: t.name,
        tableId: t.id,
        column: col.name,
        columnId: col.id,
        actionKey: key,
        tool: tool || null,
        sampleRows: sample.length,
        ran: cells.length,
        success: ok.length,
        error: cells.filter((c) => c.status === 'error').length,
        clayMetadataCells: clayObs.length,
        vendorReportedCells: vendorObs.length,
        vendorReportedAvg: vendorObs.length ? avg(vendorObs) : null,
        clayCreditsPerRun: creditsPerRun,
        catalogCreditsPerRun: price?.credits ?? null,
        claySource,
        clayUsdPerRow,
        deeplineUsdPerRow: dlUsdPerRow,
        deeplineUnit: dl?.unit ?? null,
        tableRows: total,
        clayUsdTable: clayUsdPerRow === null ? null : clayUsdPerRow * total,
        deeplineUsdTable: dlUsdPerRow === null ? null : dlUsdPerRow * total,
        note: !key
          ? 'no actionKey'
          : !tool
            ? 'no Deepline tool mapped (AI, CRM write or unmapped): not priced'
            : !dl
              ? 'Deepline price not fixed (usage-based)'
              : clayObs.length &&
                  price?.credits &&
                  Math.abs(creditsPerRun - price.credits) > 0.1 * price.credits
                ? 'Clay metadata credits differ from catalog by over 10%'
                : '',
      });
    }
  }
  const priced = rows.filter(
    (r) => r.clayUsdPerRow !== null && r.deeplineUsdPerRow !== null,
  );
  const summary = {
    plan,
    planSource,
    catalogUpdatedAt: pricing.updatedAt,
    actionColumns: rows.length,
    pricedBothSides: priced.length,
    clayUsdTable: priced.reduce((n, r) => n + r.clayUsdTable, 0),
    deeplineUsdTable: priced.reduce((n, r) => n + r.deeplineUsdTable, 0),
    metadataColumns: rows.filter((r) => r.claySource === 'metadata').length,
    catalogColumns: rows.filter((r) => r.claySource === 'catalog').length,
    unpricedColumns: rows.length - priced.length,
    caveat:
      'Extrapolated from the exported sample rows to each table\'s source row count. Deepline bills "per result" tools on a hit only, so this is an upper bound where Clay billed a miss.',
  };
  writeJson(`${dir}/cost-report.json`, { summary, columns: rows });
  const header = Object.keys(rows[0] || { table: '' });
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  fs.writeFileSync(
    `${dir}/cost-columns.csv`,
    [
      header.join(','),
      ...rows.map((r) => header.map((h) => q(r[h])).join(',')),
    ].join('\n') + '\n',
  );
  console.log(JSON.stringify(summary, null, 1));
}

// Workflow runs carry Clay's own metering: `dataCreditsUsed` and `actionCreditsUsed` per run, final at a terminal status.
// Usage: workflow-cost <dir> <workflowId> [--limit N]
async function workflowCost() {
  const wf = rest.find((a) => a.startsWith('wf_'));
  if (!wf) throw new Error('pass a workflow id (wf_...)');
  const limit = Number(opt('limit', '50'));
  const list = await clay(
    'workflows',
    'runs',
    'list',
    wf,
    '--status',
    'completed',
    '--limit',
    String(Math.min(limit, 100)),
  );
  const runs = await pool(list.data || [], 4, async (r) => {
    const d = await clay('workflows', 'runs', 'get', r.runId);
    return {
      runId: r.runId,
      status: d.status,
      dataCreditsUsed: d.dataCreditsUsed,
      actionCreditsUsed: d.actionCreditsUsed,
      entrySteps: d.totalEntrySteps ?? null,
    };
  });
  const sum = (k) => runs.reduce((n, r) => n + (r[k] || 0), 0);
  const out = {
    source: 'metadata',
    workflowId: wf,
    runs: runs.length,
    dataCreditsUsed: sum('dataCreditsUsed'),
    actionCreditsUsed: sum('actionCreditsUsed'),
    dataCreditsPerRun: runs.length
      ? sum('dataCreditsUsed') / runs.length
      : null,
    actionCreditsPerRun: runs.length
      ? sum('actionCreditsUsed') / runs.length
      : null,
    note: 'Credits only. Convert to USD with the plan rate. Completed runs only; a run still settling can read low.',
  };
  writeJson(`${dir}/workflow-cost-${wf}.json`, { summary: out, runs });
  console.log(JSON.stringify(out, null, 1));
}

async function selftest() {
  const tmp = fs.mkdtempSync(
    path.join(process.env.TMPDIR || '/tmp', 'clay-selftest-'),
  );
  fs.writeFileSync(`${tmp}/clay-runtime.js`, RUNTIME);
  const { __clay: c } = await import('file://' + `${tmp}/clay-runtime.js`);
  const t = (formula, row) =>
    new Function(
      'row',
      '__clay',
      'moment',
      '_',
      'Clay',
      `return (${parseable(translate(formula, (id) => `row[${JSON.stringify(id)}]`))});`,
    )(row, c, c.moment, c._, c.Clay);
  const eq = (a, b, why) => {
    if (JSON.stringify(a) !== JSON.stringify(b))
      throw new Error(
        `${why}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`,
      );
  };
  eq(
    c.out(t('"Job title: " + {{f_a}}?.title', {})),
    'Job title:',
    'missing path is empty, not "undefined"; output trimmed',
  );
  eq(
    c.out(t('{{f_a}}?.toLowerCase?.() || "none"', { f_a: 'X' })),
    'x',
    'method calls run on the resolved value',
  );
  eq(
    c.out(t('!{{f_a}} ? "Failed" : "Enriched"', {})),
    'Failed',
    'missing column is falsy',
  );
  eq(c.out(t('"a\nb"', {})), 'a\nb', 'raw newline in a Clay string literal');
  eq(c.out('-', 'url'), null, 'invalid url is empty');
  eq(c.out('a.com/x', 'url'), 'a.com/x', 'valid url kept');
  eq(c.out('x)@a.com', 'email'), null, 'invalid email is empty');
  eq(
    c.out('2026-05-21 23:51:18.911', 'date'),
    '2026-05-21T23:51:18.911Z',
    'naive date is UTC ISO',
  );
  eq(c.out('x'.repeat(9000)), null, 'over-long text is empty');
  eq(
    '{"P": "' + c.Clay.formatForJSON('say "hi"\n') + '"}',
    '{"P": "say \\"hi\\"\\n"}',
    'formatForJSON escapes inside quotes',
  );
  eq(
    c.moment('2026-01-31').diff(c.moment('2026-01-01'), 'days'),
    30,
    'moment diff days',
  );
  const table = [
    { Domain: 'acme.com', 'Created At': '1' },
    { Domain: 'acme.com/en', 'Created At': '2' },
  ];
  eq(
    c.lookup(table, 'Domain', 'CONTAIN', 'ACME.com'),
    { record: table[0] },
    'lookup: first match, case-insensitive',
  );
  eq(
    c.lookupMany(table, 'Domain', 'CONTAIN', 'acme')?.numberOfResults,
    2,
    'lookup many',
  );
  eq(
    hideSpecifiers('"data from "+x'),
    '"data fro\\u006d "+x',
    'bundler-safe string',
  );
  eq(
    c.waterfall(
      () => '',
      () => null,
      () => 'b@x.com',
      () => 'c@x.com',
    ),
    'b@x.com',
    'waterfall: first non-empty step',
  );
  eq(
    c.get(c.view({ raw: {}, rawV2: { contact: { email: 'a@x.com' } } }), [
      'email',
    ]),
    'a@x.com',
    'view: Clay field found inside a Deepline response',
  );
  eq(
    c.get(c.view({ email: null, data: { email: 'deep@x.com' } }), ['email']),
    '',
    'view: a field on the object wins, as in a Clay cell',
  );
  eq(
    c.get(c.view({ rawV2: { email: 'w@x.com' } }), ['data', 'email']),
    'w@x.com',
    'view: missing Clay wrapper passes through',
  );
  eq(
    c.get(
      c.view({
        rawV2: { person: { email: { email: null, status: 'UNAVAILABLE' } } },
      }),
      ['email'],
    ),
    '',
    'view: same-named nested field unwraps; null is empty',
  );
  eq(
    c.get(c.view({ rawV2: { email: 'g@x.com' } }), ['email', 0, 'email']),
    'g@x.com',
    'string satisfies a Clay list path',
  );
  eq(
    c.get(
      c.view({
        rawV2: {
          data: [
            {
              contact_info: {
                most_probable_work_email: {
                  email: 'm@x.com',
                  status: 'CATCH_ALL',
                },
              },
            },
          ],
        },
      }),
      ['most_probable_email'],
    ),
    'm@x.com',
    'renamed vendor field',
  );
  eq(
    c.hasRequired({ domain: '' }, ['domain']),
    false,
    'empty required input skips the call',
  );
  eq(
    c.searchDomain({
      rawV2: {
        organic: [
          { link: 'https://www.acme.com/about' },
          { link: 'https://x.com' },
        ],
      },
    }),
    { domain: 'acme.com', url: 'https://www.acme.com/about' },
    'Google company-to-domain: first organic host, no www',
  );
  eq(
    c.searchDomain({ raw: { organic: [] } }),
    undefined,
    'Google company-to-domain: no result is no record',
  );
  eq(
    [
      c.entityId({ raw: { entities: [{ uuid: 'u1' }] } }),
      c.entityId({ raw: { items: [{ id: 7 }] } }),
      c.entityId(undefined),
    ],
    ['u1', 7, undefined],
    'entity id from a Crunchbase or Dealroom search',
  );
  // Mapping: Google -> Serper (same capability), Crunchbase/Dealroom -> id lookup by domain, then the funding tool.
  const schema = (inputs, byok) => ({
    kind: 'tool',
    inputs: Object.fromEntries(
      Object.entries(inputs).map(([p, r]) => [p, { required: r }]),
    ),
    ...(byok && { byok: { required: true } }),
  });
  const S = {
    serper_google_search: schema({ query: true, num: false }),
    crunchbase_search_organizations: schema(
      { field_ids: true, query: true, limit: false },
      1,
    ),
    crunchbase_get_organization: schema(
      { entity_id: true, field_ids: false },
      1,
    ),
    dealroom_search_companies: schema(
      { keyword: false, keyword_type: false, limit: false, fields: false },
      1,
    ),
    dealroom_get_company_fundings: schema({ id: true }, 1),
  };
  const col = (id, name, actionKey, bind) => ({
    id,
    name,
    type: 'action',
    settings: {
      actionKey,
      inputsBinding: Object.entries(bind).map(([n, f]) => ({
        name: n,
        formulaText: f,
      })),
    },
  });
  const cols = [
    { id: 'f_n', name: 'Company', type: 'source' },
    { id: 'f_d', name: 'Domain', type: 'source' },
    col('f_g', 'Google domain', 'google-company-to-domain', {
      query: '{{f_n}}',
    }),
    col('f_c', 'Financials', 'crunchbase-enrich-company-financials', {
      company_domain: '{{f_d}}',
    }),
    col('f_v', 'Valuation', 'dealroom-get-company-valuation', {
      domain: '{{f_d}}',
    }),
  ];
  const ct = compileTable(
    { id: 't_selftest', name: 'selftest' },
    cols,
    (tool) => S[tool] ?? null,
    () => null,
    { providerOf: (tool) => tool.split('_')[0] },
  );
  const rep = Object.fromEntries(
    ct.report.filter((r) => r.tool).map((r) => [r.alias, r]),
  );
  eq(
    [
      rep.google_domain.tool,
      Boolean(rep.google_domain.sameCapability),
      rep.google_domain.substitute,
    ],
    ['serper_google_search', true, undefined],
    'Google company-to-domain runs on Serper, same capability',
  );
  eq(
    [
      rep.financials.resolveTool,
      rep.financials.tool,
      rep.financials.deeplineKey,
      rep.financials.substitute,
      rep.financials.status,
    ],
    [
      'crunchbase_search_organizations',
      'crunchbase_get_organization',
      'required',
      undefined,
      'mapped',
    ],
    'Crunchbase: id by domain, then organization, own key',
  );
  eq(
    [rep.valuation.resolveTool, rep.valuation.tool, rep.valuation.status],
    ['dealroom_search_companies', 'dealroom_get_company_fundings', 'mapped'],
    'Dealroom: id by domain, then fundings',
  );
  fs.writeFileSync(`${tmp}/${ct.name}.clay.js`, ct.js);
  const { F, IN, IF } = await import('file://' + `${tmp}/${ct.name}.clay.js`);
  eq(
    F.google_domain({ rawV2: { organic: [{ link: 'http://acme.io' }] } })
      ?.domain,
    'acme.io',
    'Serper response shaped into the Clay domain result',
  );
  eq(
    [
      IF['financials:id']({ domain: '' }),
      IF['financials:id']({ domain: 'acme.com' }),
      IF['valuation:id']({ domain: '' }),
    ],
    [false, true, false],
    'id lookup skipped without a domain',
  );
  eq(
    IN['financials:id']({ domain: 'acme.com' }).query,
    [
      {
        type: 'predicate',
        field_id: 'website_url',
        operator_id: 'domain_eq',
        values: ['acme.com'],
      },
    ],
    'Crunchbase search by website domain',
  );
  eq(
    [
      IF.financials({}, { raw: { entities: [] } }),
      IN.financials({}, { raw: { entities: [{ uuid: 'u1' }] } }).entity_id,
    ],
    [false, 'u1'],
    'funding call needs the found id',
  );
  eq(
    IN.valuation({}, { raw: { items: [{ id: 42 }] } }).id,
    42,
    'Dealroom fundings on the found id',
  );
  eq(
    [
      creditsOf({
        metadata: { creditsUsed: 3 },
        fields: { credits_consumed: 1 },
      }),
      creditsOf({ fields: { creditBurn: '2' } }),
      creditsOf({ fields: { email: 'a@b.co' } }),
    ],
    [
      { clay: 3, vendor: 1 },
      { clay: null, vendor: 2 },
      { clay: null, vendor: null },
    ],
    'cost: Clay metadata and vendor fields are read apart; string numbers read; none is null',
  );
  eq(
    parseDeeplineCost(
      '0.34 Deepline credits / $0.034 per result (managed by Deepline)',
    ),
    { usd: 0.034, unit: 'per result' },
    'cost: Deepline price parsed from describe text with a credit amount',
  );
  eq(
    parseDeeplineCost('$0.034 per result (managed by Deepline)'),
    { usd: 0.034, unit: 'per result' },
    'cost: Deepline price parsed from dollar describe text',
  );
  eq(
    clayRunPrice(
      {
        currentPlan: {
          dataCredits: 0.3,
          actionCredits: 1,
          actionCreditsApply: true,
          growthUsdPerRun: 0.017675,
          launchUsdPerRun: 0.01716,
          refundOnSuccessfulNoData: true,
        },
      },
      'growth',
    ),
    { credits: 1.3, usd: 0.017675, refund: true },
    'cost: data and action credits both count',
  );
  {
    const ext = {
      table: { id: 't_x', name: 'X' },
      fields: [
        { id: 'f_1', name: 'Email', type: 'text' },
        {
          id: 'f_2',
          name: 'Domain',
          type: 'formula',
          typeSettings: { formulaText: '{{f_1}}.split("@")[1]' },
        },
        {
          id: 'f_3',
          name: 'Find',
          type: 'action',
          actionType: 'leadmagic-find-work-email',
          typeSettings: { actionKey: 'leadmagic-find-work-email' },
        },
      ],
      exampleRecords: [
        {
          f_1: 'a@b.co',
          f_3: {
            value: { email: 'a@b.co' },
            metadata: { status: 'SUCCESS', creditsUsed: 1 },
          },
        },
        { f_1: '' },
      ],
    };
    const cols = ext.fields.map(columnFromExtract);
    const rows = rowsFromExtract(ext);
    eq(
      [cols[1].settings.formulaType, cols[2].settings.actionKey],
      ['text', 'leadmagic-find-work-email'],
      'import: formula and action settings carried into CLI column shape',
    );
    eq(
      [
        rows[0].cells.f_1.status,
        rows[1].cells.f_1.status,
        rows[0].cells.f_3.status,
        creditsOf(rows[0].cells.f_3).clay,
      ],
      ['success', 'empty', 'success', 1],
      'import: cell status and exported metadata credits preserved',
    );
  }
  {
    const d = fs.mkdtempSync(path.join(tmp, 'plan-'));
    eq(
      resolvePlan(d).plan,
      'growth',
      'plan: no billing.json defaults to growth',
    );
    fs.writeFileSync(
      `${d}/billing.json`,
      JSON.stringify({ actionExecutionPlan: false }),
    );
    eq(
      resolvePlan(d).plan,
      'legacy',
      'plan: no actionExecutionBalance means legacy',
    );
    fs.writeFileSync(
      `${d}/billing.json`,
      JSON.stringify({ actionExecutionPlan: true }),
    );
    eq(resolvePlan(d, 'launch').plan, 'launch', 'plan: --plan flag wins');
  }
  {
    eq(
      [
        'https://www.Acme.com/jobs?x=1',
        'acme.com',
        'https://linkedin.com/company/acme',
        'a@acme.com',
        'n/a',
      ].map(normDomain),
      ['acme.com', 'acme.com', '', '', ''],
      'signals: domain normalization rejects LinkedIn URLs and emails',
    );
    eq(
      normProfile('linkedin.com/in/ada-l/?utm=1'),
      'https://www.linkedin.com/in/ada-l',
      'signals: profile URL normalized',
    );
    eq(
      normProfile('https://notlinkedin.com/in/alice'),
      '',
      'signals: lookalike LinkedIn hosts are rejected',
    );
    eq(
      signalCsv([['a,b', 'c"d', '']]),
      '"a,b","c""d",\n',
      'signals: audit CSV quotes commas and quotes',
    );
    const cell = (value) => ({ status: 'success', value });
    const columns = [
      { id: 'f_li', name: 'Linkedin URL' },
      { id: 'f_web', name: 'Website URL' },
      { id: 'f_co', name: 'Company Domain' },
      { id: 'f_person', name: 'LinkedIn Profile' },
      { id: 'f_flag', name: 'Priority' },
    ];
    const table = { table: { id: 't_x', viewId: 'gv_x' }, audiences: null };
    const post = planSignal(
      {
        id: 'td_abcDEF12345',
        input: table,
        runStatus: 'Active',
        filter: null,
        signal: {
          type: 'JobPost',
          inputs: {
            companyIdentifier: { pathAsFormula: '{{f_li}}' },
            filters: {
              startFrom: 'ClayTableOfCompanies',
              job_title_keywords: ['VP Sales', 'Head of Sales'],
              seniority: ['Director'],
              locations: ['France'],
              has_recruiter: false,
            },
          },
        },
      },
      columns,
      [
        {
          cells: {
            f_li: cell('https://linkedin.com/company/a'),
            f_web: cell('https://a.com/'),
          },
        },
        {
          cells: {
            f_li: cell('https://linkedin.com/company/a2'),
            f_web: cell('www.a.com'),
          },
        },
        {
          cells: {
            f_li: cell('https://linkedin.com/company/b'),
            f_web: { status: 'empty' },
          },
        },
        // Seen on a real table: one stray domain in the LinkedIn column must not make it the domain source.
        { cells: { f_li: cell('stray.com'), f_web: cell('a.com') } },
        // Clay does not watch a row with no identifier, even though its website is valid.
        {
          id: 'r_unwatched',
          cells: { f_li: { status: 'empty' }, f_web: cell('c.com') },
        },
      ],
    );
    eq(
      [
        post.status,
        post.domainColumn,
        post.seedRows,
        post.invalidRows,
        post.payload.job_titles,
        post.payload.seniorities,
        Object.keys(post.unmapped).sort(),
      ],
      [
        'drafted',
        'Website URL',
        1,
        2,
        '"VP Sales" OR "Head of Sales"',
        undefined,
        ['locations', 'seniority'],
      ],
      'signals: LinkedIn-keyed company signal uses a real domain; titles override seniority',
    );
    const change = planSignal(
      {
        id: 'td_jobchange01',
        input: table,
        runStatus: 'Preview',
        filter: { items: [{ dataPath: ['confidence'] }] },
        signal: {
          type: 'JobChange',
          inputs: { personIdentifier: { pathAsFormula: '{{f_person}}' } },
        },
      },
      columns,
      [
        {
          cells: {
            f_person: cell('https://linkedin.com/in/ada'),
            f_co: cell('acme.com'),
            f_flag: cell(false),
          },
        },
        {
          cells: {
            f_person: cell('https://www.linkedin.com/in/ADA/'),
            f_co: cell('acme.com'),
          },
        },
        { cells: { f_person: cell('not a url'), f_co: cell('acme.com') } },
      ],
    );
    eq(
      [
        change.status,
        change.seedRows,
        change.invalidRows,
        change.seed[0].linkedin_url,
        change.payload.profile_url,
        'event filter' in change.unmapped,
        change.audit[1].at(-1),
      ],
      [
        'drafted',
        1,
        1,
        'https://www.linkedin.com/in/ada',
        '{{linkedin_url}}',
        true,
        'false',
      ],
      'signals: person seed dedupes by profile and event filter is reported',
    );
    eq(
      planSignal(
        {
          id: 'td_x',
          input: table,
          signal: {
            type: 'JobChange',
            inputs: { personIdentifier: { pathAsFormula: '{{f_e}}?.["url"]' } },
          },
        },
        columns,
        [],
      ).status,
      'skipped',
      'signals: nested identifier is skipped, not guessed',
    );
    eq(
      [
        signalSkipReason({
          signal: { type: 'CompanyTopicIntent' },
          input: table,
        }),
        signalSkipReason({
          signal: { type: 'JobPost' },
          input: { table: null, audiences: { segmentIds: ['ALL'] } },
        }),
        signalSkipReason({ signal: { type: 'JobPost' }, input: table }),
      ].map(Boolean),
      [true, true, false],
      'signals: no-equivalent and audience signals are skipped before any export',
    );
    const dupes = signalDuplicates([
      {
        id: 'td_old',
        runStatus: 'Paused',
        createdAt: '2026-01-01',
        input: table,
        filter: null,
        signal: { type: 'JobChange', inputs: { a: 1 } },
      },
      {
        id: 'td_new',
        runStatus: 'Active',
        createdAt: '2026-02-01',
        input: table,
        filter: null,
        signal: { type: 'JobChange', inputs: { a: 1 } },
      },
      {
        id: 'td_other',
        runStatus: 'Active',
        createdAt: '2026-03-01',
        input: table,
        filter: null,
        signal: { type: 'JobChange', inputs: { a: 2 } },
      },
    ]);
    eq(
      [...dupes],
      [['td_old', 'td_new']],
      'signals: an identical signal collapses onto the running one',
    );
    eq(
      signalSql('storage.t', [{ row_key: 'k', domain: "o'neil.com\0" }])[1],
      "insert into storage.t (row_key, domain) values\n('k', 'o''neil.com')\non conflict (row_key) do nothing;\n",
      'signals: seed SQL escapes quotes and strips NUL',
    );
    eq(
      signalSql('storage.t', [{ row_key: 'k', domain: 'a.com' }])[0],
      'create table storage.t (row_key text primary key, domain text);\n',
      'signals: a re-export fails instead of merging into an existing table',
    );
  }
  console.log('selftest ok');
}

// ---------------------------------------------------------------- signals (read-only; drafts Fleets, never deploys)
const SIGNAL_MONITORS = {
  JobChange: {
    tool: 'deepline_native.contact_radar',
    radar: 'contact_job_changes',
    id: 'personIdentifier',
    grain: 'person',
  },
  Promotion: {
    tool: 'deepline_native.company_radar',
    radar: 'company_promotions',
    id: 'personIdentifier',
    grain: 'company',
  },
  NewHire: {
    tool: 'deepline_native.company_radar',
    radar: 'company_new_hires',
    id: 'companyIdentifier',
    grain: 'company',
  },
  JobPost: {
    tool: 'deepline_native.company_radar',
    radar: 'company_job_openings',
    id: 'companyIdentifier',
    grain: 'company',
  },
  News: {
    tool: 'deepline_native.company_radar',
    radar: 'company_mentions',
    id: 'companyDomain',
    grain: 'company',
  },
};
const SIGNAL_NO_MONITOR = {
  PersonTopicIntent: 'Deepline has no topic-intent monitor.',
  CompanyTopicIntent: 'Deepline has no topic-intent monitor.',
  Custom: 'A Custom signal watches an arbitrary action. Rebuild it as a Play.',
  LinkedinPostMentions:
    'Clay discontinued this type. Consider a company_social_engagements monitor.',
};
// Clay seniority -> Deepline `seniorities`. Values with no honest match stay out and are reported.
const SIGNAL_SENIORITY = {
  founder: 'Owner',
  owner: 'Owner',
  partner: 'Partner',
  'c-suite': 'CXO',
  executive: 'CXO',
  vp: 'Vice President',
  director: 'Director',
  manager: 'Manager',
  senior: 'Senior',
  entry: 'Entry',
  'entry level': 'Entry',
  intern: 'Training',
  internship: 'Training',
};
// Search plumbing, not intent: these do not change which events a signal is looking for.
const SIGNAL_PLUMBING = new Set([
  'startFrom',
  'start_from_method',
  'company_identifier',
  'company_record_id',
  'company_table_id',
  'exclude_job_identifiers',
  'limit',
  'limit_per_company',
  'autoAdvanceEarliestPublishDate',
]);
const normDomain = (v) => {
  const host = String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .split(/[/?#]/)[0]
    .replace(/:\d+$/, '')
    .replace(/^www\./, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) &&
    !/(^|\.)linkedin\.com$/.test(host)
    ? host
    : '';
};
const normProfile = (v) => {
  const m =
    /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)?linkedin\.com\/in\/([^/?#\s]+)/i.exec(
      String(v ?? '').trim(),
    );
  return m ? `https://www.linkedin.com/in/${m[1]}` : '';
};
function signalSkipReason(s) {
  const type = s.signal?.type;
  if (!SIGNAL_MONITORS[type])
    return SIGNAL_NO_MONITOR[type] ?? `No monitor mapping for ${type}.`;
  // ponytail: audience records need a per-entity export; add it when an audience-based signal has to move.
  if (s.input?.audiences)
    return 'Audience-based signal. Export the segment by hand, then use the same Fleet shape.';
  if (!s.input?.table) return 'The signal has no watched table.';
  return null;
}
// Identical watches bill twice in Clay and would bill twice here. Keep the one that is running.
function signalDuplicates(details) {
  const kept = new Map();
  const dupes = new Map();
  const order = [...details].sort(
    (a, b) =>
      (a.runStatus === 'Active' ? 0 : 1) - (b.runStatus === 'Active' ? 0 : 1) ||
      String(a.createdAt).localeCompare(String(b.createdAt)),
  );
  for (const s of order) {
    const key = JSON.stringify([
      s.signal?.type,
      s.input,
      s.signal?.inputs,
      s.filter,
    ]);
    if (kept.has(key)) dupes.set(s.id, kept.get(key));
    else kept.set(key, s.id);
  }
  return dupes;
}
function signalFilters(filters) {
  const isSet = (v) =>
    !(
      v == null ||
      v === false ||
      v === '' ||
      (typeof v === 'object' && !Object.keys(v).length)
    );
  const f = Object.fromEntries(
    Object.entries(filters ?? {}).filter(
      ([k, v]) => isSet(v) && !SIGNAL_PLUMBING.has(k),
    ),
  );
  const payload = {};
  // Terms are placed in a quoted expression inside a Handlebars template, so these characters cannot pass through.
  const titles = f.job_title_keywords;
  if (titles?.every((t) => !/["{}]/.test(t))) {
    payload.job_titles = titles.map((t) => `"${t}"`).join(' OR ');
    delete f.job_title_keywords;
  } else if (!titles) delete f.job_title_mode;
  if (f.job_title_seniority_match_mode === 'exact')
    delete f.job_title_seniority_match_mode;
  const levelKey = ['job_title_seniority_levels_v2', 'seniority'].find(
    (k) => f[k],
  );
  // `job_titles` overrides `seniorities` on the monitor, so sending both would imply a filter that does not apply.
  if (levelKey && !payload.job_titles) {
    const levels = f[levelKey];
    const mapped = levels.map((l) => SIGNAL_SENIORITY[String(l).toLowerCase()]);
    payload.seniorities = [...new Set(mapped.filter(Boolean))];
    if (!payload.seniorities.length) delete payload.seniorities;
    const lost = levels.filter((_, i) => !mapped[i]);
    if (lost.length) f[levelKey] = lost;
    else delete f[levelKey];
  }
  return { payload, unmapped: f };
}
function planSignal(s, columns, rows) {
  const m = SIGNAL_MONITORS[s.signal.type];
  const inputs = s.signal.inputs ?? {};
  const plainField = (ref) =>
    /^\{\{(f_\w+)\}\}$/.exec(String(ref?.pathAsFormula ?? '').trim())?.[1];
  const text = (row, f) => {
    const c = row.cells?.[f];
    return c?.status === 'success' &&
      ['string', 'number'].includes(typeof c.value)
      ? String(c.value).trim()
      : '';
  };
  // Identifiers use `text`. A view can filter on anything, so the audit keeps booleans, objects and cell states.
  const auditText = (row, f) => {
    const c = row.cells?.[f];
    if (c?.status !== 'success')
      return c?.status && c.status !== 'empty' ? `[${c.status}]` : '';
    return typeof c.value === 'object' && c.value !== null
      ? JSON.stringify(c.value)
      : String(c.value ?? '');
  };
  const skip = (reason) => ({ status: 'skipped', reason });
  const idField = plainField(inputs[m.id]);
  // ponytail: `rows list` has no structured `fields`; a nested identifier needs `rows get` per row.
  if (m.grain === 'person' && !idField)
    return skip(
      `Identifier ${inputs[m.id]?.pathAsFormula} is nested. Export it by hand.`,
    );
  const score = (f) => rows.filter((r) => normDomain(text(r, f))).length;
  const signalFields = [
    plainField(inputs.initialCompanyIdentifier),
    idField,
  ].filter(Boolean);
  const named = columns
    .filter(
      (c) =>
        /domain|website|\burl\b/i.test(c.name) &&
        !/linkedin|e-?mail|previous|new company/i.test(c.name),
    )
    .map((c) => c.id)
    .sort((a, b) => score(b) - score(a));
  // A single stray domain must not qualify a column of LinkedIn URLs, so most filled values have to be domains.
  const mostlyDomains = (f) =>
    score(f) * 2 > rows.filter((r) => text(r, f)).length;
  const domainField =
    signalFields.find(mostlyDomains) ?? named.find(mostlyDomains);
  if (!domainField)
    return skip(
      'No column has valid company domains, which every monitor here requires.',
    );

  const seed = new Map();
  // Every source row behind a seed row, so a view filter or a person-level Play filter can still be applied.
  const audit = [['row_key', 'clay_row_id', ...columns.map((c) => c.name)]];
  let invalidRows = 0;
  for (const r of rows) {
    const domain = normDomain(text(r, domainField));
    const linkedin_url =
      m.grain === 'person' ? normProfile(text(r, idField)) : '';
    // Clay silently does not watch a row with an empty identifier, even when another column could resolve it.
    if (
      !domain ||
      (idField && !text(r, idField)) ||
      (m.grain === 'person' && !linkedin_url)
    ) {
      invalidRows++;
      continue;
    }
    const identity = m.grain === 'person' ? linkedin_url.toLowerCase() : domain;
    const row_key = createHash('sha256')
      .update(identity)
      .digest('hex')
      .slice(0, 16);
    audit.push([row_key, r.id, ...columns.map((c) => auditText(r, c.id))]);
    if (!seed.has(row_key))
      seed.set(row_key, {
        row_key,
        ...(m.grain === 'person' ? { linkedin_url } : {}),
        domain,
      });
  }
  if (!seed.size)
    return skip('No watched row has the identifiers a monitor requires.');

  const { payload: filterPayload, unmapped } = signalFilters(inputs.filters);
  if (s.filter?.items?.length) unmapped['event filter'] = s.filter;
  const domainColumn = columns.find((c) => c.id === domainField)?.name;
  const warnings = [
    `Seeded every table row. The CLI cannot read view ${s.input.table.viewId}, so use the audit CSV to remove rows outside that view from the seed table before deploying.`,
  ];
  if (!idField)
    warnings.push(
      `Identifier ${inputs[m.id]?.pathAsFormula} is nested, so rows Clay could not watch may be included. Check the audit CSV.`,
    );
  if (domainField !== signalFields[0])
    warnings.push(
      `Domains come from "${domainColumn}", a column the Clay signal did not use. Confirm it.`,
    );
  if (inputs.lookBackTimeWindowInMonths)
    warnings.push(
      'Clay lookback was not carried over. Set updates_since only if you want past events again, and expect to pay for them.',
    );
  if (s.signal.type === 'Promotion')
    warnings.push(
      'Clay watches people, this monitor watches their companies. Filter to tracked people in the Play; every company promotion is still charged.',
    );
  if (s.signal.type === 'News')
    warnings.push(
      'company_mentions has no topic filter, so all mentions are charged. Funding exists only as the global industry_funding_rounds feed.',
    );
  if (!['Active', 'Preview'].includes(s.runStatus))
    warnings.push(
      `The Clay signal is ${s.runStatus}. Confirm it should move at all.`,
    );

  const slug = `${m.radar}-${s.id.slice(-8)}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
  return {
    status: 'drafted',
    tool: m.tool,
    radar: m.radar,
    fleet: `clay-${slug}`,
    table: `clay_signal_${slug.replaceAll('-', '_')}`,
    domainColumn,
    totalRows: rows.length,
    seedRows: seed.size,
    invalidRows,
    payload: {
      radar_type: m.radar,
      ...(m.grain === 'person' ? { profile_url: '{{linkedin_url}}' } : {}),
      domain: '{{domain}}',
      ...filterPayload,
    },
    unmapped,
    warnings,
    seed: [...seed.values()],
    audit,
  };
}
// Returns [create, insert, ...]. `deepline db query` takes one statement per file. The create has no
// `if not exists`: a re-export must not merge into a table, because inserts cannot remove or correct a target.
function signalSql(table, seed) {
  const cols = Object.keys(seed[0]);
  const lit = (v) =>
    `'${String(v).replaceAll('\0', '').replaceAll("'", "''")}'`;
  const files = [
    `create table ${table} (${cols
      .map((c) => `${c} text${c === 'row_key' ? ' primary key' : ''}`)
      .join(', ')});\n`,
  ];
  for (let i = 0; i < seed.length; i += 500)
    files.push(
      `insert into ${table} (${cols.join(', ')}) values\n${seed
        .slice(i, i + 500)
        .map((r) => `(${cols.map((c) => lit(r[c])).join(', ')})`)
        .join(',\n')}\non conflict (row_key) do nothing;\n`,
    );
  return files;
}
const signalCsv = (rows) =>
  rows
    .map((row) =>
      row
        .map((v) =>
          /[",\r\n]/.test(v) ? `"${String(v).replaceAll('"', '""')}"` : v,
        )
        .join(','),
    )
    .join('\n') + '\n';
async function allTableRows(tableId) {
  const rows = [];
  let cursor;
  let truncated = false;
  do {
    const page = await clay(
      'tables',
      'rows',
      'list',
      tableId,
      '--limit',
      '100',
      ...(cursor ? ['--cursor', cursor] : []),
    );
    rows.push(...page.data);
    cursor = page.cursor;
    truncated ||= Boolean(page.truncated);
  } while (cursor);
  return { rows, truncated };
}
async function signalsToFleets() {
  const out = `${dir}/signals`;
  // Files from an earlier export would otherwise be run alongside the new ones.
  if (fs.existsSync(out))
    throw new Error(`${out} already exists. Use a new <dir> for each export.`);
  const only = opt('signals')?.split(',');
  const list = (await clay('signals', 'list')).data.filter(
    (s) => !only || only.includes(s.id),
  );
  const details = await pool(list, 4, (s) => clay('signals', 'get', s.id));
  const dupes = signalDuplicates(details);
  const workspace = details[0]?.workspace ?? null;
  const cache = new Map();
  const tableData = (id) => {
    if (!cache.has(id))
      cache.set(
        id,
        Promise.all([allTableRows(id), clay('tables', 'columns', 'list', id)]),
      );
    return cache.get(id);
  };
  const report = [];
  for (const s of details) {
    const base = {
      id: s.id,
      name: s.name,
      type: s.signal?.type,
      runStatus: s.runStatus,
      watches: s.input,
    };
    const reason = dupes.has(s.id)
      ? `Duplicate of ${dupes.get(s.id)}.`
      : signalSkipReason(s);
    if (reason) {
      report.push({ ...base, status: 'skipped', reason });
      continue;
    }
    const [{ rows, truncated }, cols] = await tableData(s.input.table.id);
    if (truncated) {
      report.push({
        ...base,
        status: 'skipped',
        reason:
          'Clay returned only a sample of this bulk enrichment table. Export the full list by hand.',
      });
      continue;
    }
    const { seed, audit, ...plan } = planSignal(s, cols.data, rows);
    if (plan.status === 'drafted') {
      fs.mkdirSync(`${out}/fleets`, { recursive: true });
      const file = `${out}/fleets/${plan.fleet}.fleet.json`;
      try {
        for (const args of [
          [
            'init',
            plan.fleet,
            '--source',
            `storage.${plan.table}`,
            '--key',
            'row_key',
            '--tool',
            plan.tool,
            '--payload',
            JSON.stringify(plan.payload),
            '--limit',
            String(plan.seedRows),
            '--out',
            file,
          ],
          ['lint', '--file', file],
        ])
          execFileSync('deepline', ['monitors', 'fleets', ...args], {
            stdio: 'pipe',
          });
      } catch (e) {
        plan.status = 'blocked';
        fs.rmSync(file, { force: true });
        plan.reason = `Fleet validation failed: ${String(e.stderr || e.message).slice(0, 400)}`;
      }
      if (plan.status === 'drafted') {
        fs.mkdirSync(`${out}/seeds`, { recursive: true });
        fs.mkdirSync(`${out}/rows`, { recursive: true });
        fs.writeFileSync(`${out}/rows/${plan.table}.csv`, signalCsv(audit));
        signalSql(`storage.${plan.table}`, seed).forEach((sql, i) =>
          fs.writeFileSync(
            `${out}/seeds/${plan.table}.${String(i).padStart(3, '0')}.sql`,
            sql,
          ),
        );
      }
    }
    report.push({ ...base, ...plan });
  }
  writeJson(`${out}/report.json`, { workspace, signals: report });
  console.table(
    report.map((r) => ({
      id: r.id,
      type: r.type,
      status: r.status,
      seedRows: r.seedRows ?? '',
      invalidRows: r.invalidRows ?? '',
      unmapped: Object.keys(r.unmapped ?? {}).join(', '),
      reason: r.reason ?? '',
    })),
  );
  console.log(
    `Clay workspace: ${workspace?.name ?? 'unknown'}. Report: ${out}/report.json. Nothing was deployed.`,
  );
}

const cmds = {
  export: exportWorkspace,
  compile: compileWorkspace,
  sample: sampleColumn,
  parity,
  check: checkAll,
  import: importExtracts,
  cost,
  'workflow-cost': workflowCost,
  signals: signalsToFleets,
  selftest,
};
if (!cmds[cmd] || (!dir && cmd !== 'selftest')) {
  console.error(
    'usage: clay-to-deepline.mjs <export|import|compile|parity|check|cost|workflow-cost|signals> <dir> [extract.json ...] [--rows N] (--tables t_a,t_b | --workspace) [--signals td_a,td_b] [--plan launch|growth|legacy] [--pricing file] | selftest',
  );
  process.exit(2);
}
await cmds[cmd]();
