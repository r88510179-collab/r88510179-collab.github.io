// Run one of the Commissioner Workspace psql release scripts over Neon SQL-over-HTTP, as ONE transaction.
// psql cannot reach Neon from this container (TCP 5432 refused); HTTPS works. The script is executed exactly as written,
// after three mechanical, checked transformations that psql itself performs:
//   1. \ir <file>            -> the file's text, inlined (relative to the including file), recursively
//   2. \set ON_ERROR_STOP on -> dropped (a batch stops at the first error and rolls the whole transaction back)
//   3. ... \gset <prefix>    -> ... ;   (psql only stores the result in variables nobody reads)
//   4. :'name'               -> 'value' (only at top level: never inside strings, comments or dollar-quoted bodies)
// Anything else that looks like a psql meta-command makes it stop before any network call (fail closed).
// The statements are split with the release tool's own tested splitter (alerts-sender/release-lib.mjs), the script's own
// BEGIN/COMMIT are replaced by the batch's single transaction, and any other transaction-control statement is refused.
// The connection string is read from a file and never printed.
import {readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {splitSqlScript} from '/home/user/commercial-v1-audit-sandbox/pool-platform/alerts-sender/release-lib.mjs';

const args = process.argv.slice(2);
const opt = {vars: {}, mode: 'rw'};
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--script') opt.script = args[++i];
  else if (a === '--uri-file') opt.uriFile = args[++i];
  else if (a === '--var') { const [k, ...v] = args[++i].split('='); opt.vars[k] = v.join('='); }
  else if (a === '--mode') opt.mode = args[++i];
  else if (a === '--out') opt.out = args[++i];
  else if (a === '--dry-run') opt.dry = true;
  else throw new Error(`unknown argument ${a}`);
}
if (!opt.script) throw new Error('--script is required');
if (!['rw', 'ro'].includes(opt.mode)) throw new Error('--mode must be rw or ro');

function flatten(file, depth = 0) {
  if (depth > 8) throw new Error('include depth exceeded');
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (/^\s*\\set\s+ON_ERROR_STOP\s+on\s*$/.test(line)) { out.push(`-- [runner] dropped: ${line.trim()}`); continue; }
    const inc = /^\s*\\ir\s+(\S+)\s*$/.exec(line);
    if (inc) {
      out.push(`-- [runner] begin \\ir ${inc[1]}`, flatten(resolve(dirname(file), inc[1]), depth + 1), `-- [runner] end \\ir ${inc[1]}`);
      continue;
    }
    const gset = /^(.*\S)\s+\\gset(\s+[A-Za-z_][A-Za-z0-9_]*)?\s*$/.exec(line);
    if (gset) { out.push(`${gset[1]};`); continue; }
    if (line.includes('\\gset')) throw new Error(`unhandled \\gset form: ${line}`);
    if (/^\s*\\/.test(line)) throw new Error(`unhandled psql meta-command: ${line}`);
    out.push(line);
  }
  return out.join('\n');
}

const literal = v => `'${String(v).replace(/'/g, "''")}'`;

// Same lexing as splitSqlScript; substitutes :'name' only at top level and refuses any other top-level backslash.
function substitute(text, vars, used) {
  let out = '', i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i], next = text[i + 1];
    if (c === '-' && next === '-') { const eol = text.indexOf('\n', i); const end = eol < 0 ? n : eol + 1; out += text.slice(i, end); i = end; continue; }
    if (c === '/' && next === '*') {
      let depth = 1, j = i + 2;
      while (j < n && depth) { if (text[j] === '/' && text[j + 1] === '*') { depth++; j += 2; } else if (text[j] === '*' && text[j + 1] === '/') { depth--; j += 2; } else j++; }
      if (depth) throw new Error('unterminated block comment');
      out += text.slice(i, j); i = j; continue;
    }
    if (c === ':' && next === "'" && text[i - 1] !== ':') {
      const m = /^:'([A-Za-z_][A-Za-z0-9_]*)'/.exec(text.slice(i, i + 100));
      if (!m) throw new Error(`unexpected :' at offset ${i}`);
      if (!Object.hasOwn(vars, m[1])) throw new Error(`psql variable not given: ${m[1]}`);
      out += literal(vars[m[1]]); used.add(m[1]); i += m[0].length; continue;
    }
    if (c === "'" || c === '"') {
      const eString = c === "'" && /[Ee]/.test(text[i - 1] || '') && !/[A-Za-z0-9_]/.test(text[i - 2] || '');
      let j = i + 1;
      for (;;) {
        if (j >= n) throw new Error('unterminated string or identifier');
        if (eString && text[j] === '\\') { j += 2; continue; }
        if (text[j] === c) { if (text[j + 1] === c) { j += 2; continue; } j++; break; }
        j++;
      }
      out += text.slice(i, j); i = j; continue;
    }
    if (c === '$' && !/[A-Za-z0-9_]/.test(text[i - 1] || '')) {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i, i + 80));
      if (tag) {
        const close = text.indexOf(tag[0], i + tag[0].length);
        if (close < 0) throw new Error(`unterminated dollar-quoted body ${tag[0]}`);
        const end = close + tag[0].length;
        out += text.slice(i, end); i = end; continue;
      }
    }
    if (c === '\\') throw new Error(`top-level backslash at offset ${i}: ${JSON.stringify(text.slice(i, i + 40))}`);
    out += c; i++;
  }
  return out;
}

const sha = s => createHash('sha256').update(s).digest('hex');
const used = new Set();
const flat = substitute(flatten(resolve(opt.script)), opt.vars, used);
for (const k of Object.keys(opt.vars)) if (!used.has(k)) throw new Error(`variable given but never used: ${k}`);
const stripLead = s => s.replace(/^(\s*(--[^\n]*\n|\/\*[\s\S]*?\*\/))*\s*/, '');
const statements = splitSqlScript(flat).filter(s => !/^BEGIN\s+TRANSACTION\s+READ\s+ONLY$/i.test(stripLead(s).trim()));
const control = statements.filter(s => /^(BEGIN|START\s+TRANSACTION|COMMIT|END|ROLLBACK|ABORT|SAVEPOINT|RELEASE|PREPARE\s+TRANSACTION)\b/i.test(stripLead(s)));
if (control.length) throw new Error(`transaction-control statement left in the batch: ${control.map(s => stripLead(s).slice(0, 40)).join(' | ')}`);
const kinds = {};
for (const s of statements) { const k = stripLead(s).split(/\s+/).slice(0, 2).join(' ').toUpperCase(); kinds[k] = (kinds[k] || 0) + 1; }
const header = [
  `script ${opt.script}`,
  `mode ${opt.mode === 'ro' ? 'READ ONLY' : 'READ WRITE'} transaction, isolation READ COMMITTED`,
  `variables ${JSON.stringify(opt.vars)}`,
  `flattened_sha256 ${sha(flat)} (${flat.length} chars)`,
  `statements ${statements.length} ${JSON.stringify(kinds)}`
];
const lines = [...header];
const finish = code => { if (opt.out) writeFileSync(opt.out, `${lines.join('\n')}\n`); process.exit(code); };
if (opt.dry) { console.log(lines.join('\n')); finish(0); }

const uri = readFileSync(opt.uriFile, 'utf8').trim();
const host = new URL(uri).hostname;
const started = Date.now();
let response, data;
try {
  response = await fetch(`https://${host}/sql`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(180000),
    headers: {'Content-Type': 'application/json', 'Neon-Connection-String': uri, 'Neon-Raw-Text-Output': 'true', 'Neon-Array-Mode': 'true',
      'Neon-Batch-Isolation-Level': 'ReadCommitted', 'Neon-Batch-Read-Only': opt.mode === 'ro' ? 'true' : 'false', 'Neon-Batch-Deferrable': 'false'},
    body: JSON.stringify({queries: statements.map(query => ({query, params: []}))})
  });
  data = await response.json().catch(() => null);
} catch (error) {
  lines.push(`RESULT network error: ${error.cause?.code || error.message}`);
  console.log(lines.join('\n')); finish(2);
}
lines.push(`http ${response.status} in ${Date.now() - started} ms`);
if (!response.ok) {
  const e = data || {};
  lines.push(`RESULT REFUSED (whole transaction rolled back): ${e.message || 'no message'}${e.code ? ` [${e.code}]` : ''}${e.detail ? ` detail: ${e.detail}` : ''}${e.where ? ` where: ${String(e.where).split('\n')[0]}` : ''}`);
  console.log(lines.join('\n')); finish(1);
}
lines.push('RESULT COMMITTED (every statement succeeded)');
for (const result of data.results || []) for (const row of result.rows || []) lines.push(row.map(v => (v === null ? '' : v)).join('|'));
console.log(lines.join('\n'));
finish(0);
