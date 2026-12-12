// Mini servidor compatible con PostgREST + Auth de Supabase, solo para filmar
// la app real contra una base local con datos de demostración. No es producción.
import http from "node:http";
import pg from "pg";

const pool = new pg.Pool({ database: "vg", user: "postgres", host: "127.0.0.1", password: "pg" });
const USER_ID = "11111111-1111-4111-8111-111111111111";
const USER = { id: USER_ID, aud: "authenticated", role: "authenticated", email: "demo@vetguard.app", app_metadata: {}, user_metadata: { full_name: "Laura Pérez" }, created_at: new Date().toISOString() };

let fks = null; // [{table, column, ftable, fcolumn, name}]
async function loadFks() {
  const { rows } = await pool.query(`
    select c.conname as name, cl.relname as table, fcl.relname as ftable,
      array(select a.attname from unnest(c.conkey) with ordinality k(n,i) join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.n order by k.i)::text[] as cols,
      array(select a.attname from unnest(c.confkey) with ordinality k(n,i) join pg_attribute a on a.attrelid=c.confrelid and a.attnum=k.n order by k.i)::text[] as fcols
    from pg_constraint c join pg_class cl on cl.oid=c.conrelid join pg_class fcl on fcl.oid=c.confrelid
    join pg_namespace n on n.oid=cl.relnamespace join pg_namespace fn on fn.oid=fcl.relnamespace
    where c.contype='f' and n.nspname='public' and fn.nspname='public'`);
  // preferir FKs simples sobre compuestas (org_id, x_id) cuando hay ambas
  rows.sort((x, y) => x.cols.length - y.cols.length);
  for (const r of rows) { r.column = r.cols[r.cols.length - 1]; r.fcolumn = r.fcols[r.fcols.length - 1]; }
  fks = rows;
}

const qi = (s) => '"' + String(s).replace(/"/g, '""') + '"';

// --- parser de select -------------------------------------------------------
function splitTop(s, sep = ",") {
  const out = []; let depth = 0, cur = "", q = false;
  for (const ch of s) {
    if (ch === '"') q = !q;
    if (!q && ch === "(") depth++;
    if (!q && ch === ")") depth--;
    if (!q && depth === 0 && ch === sep) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}
function parseSelect(s) {
  return splitTop(s || "*").map((item) => {
    const m = item.match(/^(?:([\w]+):)?([\w]+)(?:!([\w]+))?\((.*)\)$/s);
    if (m) return { embed: true, alias: m[1] || m[2], table: m[2], hint: m[3], inner: m[3] === "inner", children: parseSelect(m[4]) };
    const c = item.match(/^(?:([\w]+):)?([\w*]+)(?:::\w+)?$/);
    if (!c) throw new Error("select no soportado: " + item);
    return { col: c[2], alias: c[1] || c[2] };
  });
}

function relation(base, target, hint) {
  const hintFk = (r) => !hint || hint === "inner" || r.name === hint || r.cols.includes(hint);
  let r = fks.find((f) => f.table === base && f.ftable === target && hintFk(f));
  if (r) return { kind: "one", on: (b, t) => r.cols.map((c, i) => `${t}.${qi(r.fcols[i])} = ${b}.${qi(c)}`).join(" and ") };
  r = fks.find((f) => f.table === target && f.ftable === base && hintFk(f));
  if (r) return { kind: "many", on: (b, t) => r.cols.map((c, i) => `${t}.${qi(c)} = ${b}.${qi(r.fcols[i])}`).join(" and ") };
  throw new Error(`sin relación ${base} -> ${target}`);
}

let aliasN = 0;
function jsonExpr(table, alias, items, embedFilters, params) {
  const parts = [];
  for (const it of items) {
    if (it.embed) {
      const t = `t${++aliasN}`;
      const rel = relation(table, it.table, it.hint);
      const inner = jsonExpr(it.table, t, it.children, {}, params);
      const where = [rel.on(alias, t), ...(embedFilters[it.alias] ?? []).map((f) => f(t))].join(" and ");
      const sub = rel.kind === "one"
        ? `(select ${inner} from public.${qi(it.table)} ${t} where ${where} limit 1)`
        : `coalesce((select json_agg(${inner}) from public.${qi(it.table)} ${t} where ${where}), '[]'::json)`;
      parts.push(`'${it.alias}', ${sub}`);
    } else if (it.col === "*") {
      parts.push(`'__star__', to_jsonb(${alias})`);
    } else {
      parts.push(`'${it.alias}', ${alias}.${qi(it.col)}`);
    }
  }
  // json_build_object tiene un límite de argumentos; se combinan jsonb
  const star = parts.find((p) => p.startsWith("'__star__'"));
  const rest = parts.filter((p) => p !== star);
  const chunks = [];
  for (let i = 0; i < rest.length; i += 40) chunks.push(`jsonb_build_object(${rest.slice(i, i + 40).join(", ")})`);
  const all = [star ? star.replace("'__star__', ", "") : null, ...chunks].filter(Boolean);
  return all.length ? all.join(" || ") : "'{}'::jsonb";
}

// --- filtros -----------------------------------------------------------------
function unq(v) { return v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v; }
function cond(col, opExpr, params, alias) {
  let negate = false; let expr = opExpr;
  if (expr.startsWith("not.")) { negate = true; expr = expr.slice(4); }
  const dot = expr.indexOf(".");
  const op = expr.slice(0, dot); const val = expr.slice(dot + 1);
  const c = `${alias}.${qi(col)}`;
  const p = (v) => { params.push(v); return `$${params.length}`; };
  let sql;
  switch (op) {
    case "eq": sql = `${c} = ${p(unq(val))}`; break;
    case "neq": sql = `${c} <> ${p(unq(val))}`; break;
    case "gt": sql = `${c} > ${p(unq(val))}`; break;
    case "gte": sql = `${c} >= ${p(unq(val))}`; break;
    case "lt": sql = `${c} < ${p(unq(val))}`; break;
    case "lte": sql = `${c} <= ${p(unq(val))}`; break;
    case "like": sql = `${c}::text like ${p(unq(val).replace(/\*/g, "%"))}`; break;
    case "ilike": sql = `${c}::text ilike ${p(unq(val).replace(/\*/g, "%"))}`; break;
    case "is": sql = `${c} is ${val === "null" ? "null" : val === "true" ? "true" : val === "false" ? "false" : "unknown"}`; break;
    case "in": { const vals = splitTop(val.replace(/^\(|\)$/g, "")).map(unq); sql = vals.length ? `${c}::text = any(${p(vals)}::text[])` : "false"; break; }
    case "cs": sql = `${c} @> ${p(val.replace(/^\{|\}$/g, "").length ? "{" + val.replace(/^\{|\}$/g, "") + "}" : "{}")}`; break;
    case "ov": sql = `${c} && ${p("{" + val.replace(/^\(|\)$|^\{|\}$/g, "") + "}")}`; break;
    default: throw new Error("operador no soportado: " + op);
  }
  return negate ? `not (${sql})` : sql;
}
function orCond(expr, params, alias) {
  const items = splitTop(expr.replace(/^\(|\)$/g, ""));
  return "(" + items.map((it) => {
    if (it.startsWith("and(")) return "(" + splitTop(it.slice(4, -1)).map((x) => orItem(x, params, alias)).join(" and ") + ")";
    return orItem(it, params, alias);
  }).join(" or ") + ")";
}
function orItem(it, params, alias) {
  const d = it.indexOf(".");
  return cond(it.slice(0, d), it.slice(d + 1), params, alias);
}

async function withUser(fn) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true), set_config('role', 'authenticated', true)`, [USER_ID, JSON.stringify({ sub: USER_ID, role: "authenticated", email: USER.email })]);
    const r = await fn(client);
    await client.query("commit");
    return r;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function handleTable(req, res, table, url) {
  if (!fks) await loadFks();
  aliasN = 0;
  const params = [];
  const sp = url.searchParams;
  const items = parseSelect(sp.get("select") || "*");
  const where = []; const embedFilters = {}; const innerExists = [];
  let order = []; let limit = null; let offset = null;
  for (const [k, v] of sp.entries()) {
    if (k === "select" || k === "columns") continue;
    if (k === "order") { order = splitTop(v).map((o) => { const [col, ...mods] = o.split("."); let s = `b.${qi(col)}`; s += mods.includes("desc") ? " desc" : " asc"; if (mods.includes("nullsfirst")) s += " nulls first"; if (mods.includes("nullslast")) s += " nulls last"; return s; }); continue; }
    if (k === "limit") { limit = Number(v); continue; }
    if (k === "offset") { offset = Number(v); continue; }
    if (k === "or") { where.push(orCond(v, params, "b")); continue; }
    if (k === "and") { where.push("(" + splitTop(v.replace(/^\(|\)$/g, "")).map((x) => orItem(x, params, "b")).join(" and ") + ")"); continue; }
    if (k.includes(".")) {
      const [emb, col] = k.split(".");
      (embedFilters[emb] ??= []).push((t) => cond(col, v, params, t));
      continue;
    }
    where.push(cond(k, v, params, "b"));
  }
  // !inner: la fila base debe tener el recurso embebido (con sus filtros)
  for (const it of items.filter((i) => i.embed && i.inner)) {
    const rel = relation(table, it.table, it.hint);
    const t = `x${++aliasN}`;
    const f = (embedFilters[it.alias] ?? []).map((fn) => fn(t));
    innerExists.push(`exists (select 1 from public.${qi(it.table)} ${t} where ${[rel.on("b", t), ...f].join(" and ")})`);
  }
  const range = req.headers["range"];
  if (range) { const m = range.match(/(\d+)-(\d+)/); if (m) { offset = Number(m[1]); limit = Number(m[2]) - Number(m[1]) + 1; } }
  const json = jsonExpr(table, "b", items, embedFilters, params);
  const whereSql = [...where, ...innerExists].length ? "where " + [...where, ...innerExists].join(" and ") : "";
  const sql = `select ${json} as j from public.${qi(table)} b ${whereSql} ${order.length ? "order by " + order.join(", ") : ""} ${limit != null ? "limit " + limit : ""} ${offset ? "offset " + offset : ""}`;
  const prefer = String(req.headers["prefer"] || "");
  const wantCount = /count=(exact|planned|estimated)/.test(prefer);
  const { rows, count } = await withUser(async (c) => {
    const r = req.method === "HEAD" ? { rows: [] } : await c.query(sql, params);
    let count = null;
    if (wantCount) { const cr = await c.query(`select count(*)::int as n from public.${qi(table)} b ${whereSql}`, params); count = cr.rows[0].n; }
    return { rows: r.rows.map((x) => x.j), count };
  });
  const headers = { "Content-Type": "application/json" };
  const start = offset ?? 0;
  headers["Content-Range"] = `${rows.length ? `${start}-${start + rows.length - 1}` : "*"}/${count ?? "*"}`;
  const accept = String(req.headers["accept"] || "");
  if (accept.includes("vnd.pgrst.object")) {
    if (rows.length !== 1) { res.writeHead(406, headers); return res.end(JSON.stringify({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows` })); }
    res.writeHead(200, headers); return res.end(JSON.stringify(rows[0]));
  }
  res.writeHead(200, headers);
  res.end(req.method === "HEAD" ? undefined : JSON.stringify(rows));
}

async function handleInsert(req, res, table, url, body) {
  if (!fks) await loadFks();
  const rowsIn = [].concat(JSON.parse(body || "[]"));
  const sel = url.searchParams.get("select");
  const out = await withUser(async (c) => {
    const res2 = [];
    for (const row of rowsIn) {
      const keys = Object.keys(row).filter((k) => row[k] !== undefined);
      const vals = keys.map((k) => (row[k] !== null && typeof row[k] === "object" && !Array.isArray(row[k]) ? JSON.stringify(row[k]) : row[k]));
      const ins = await c.query(`insert into public.${qi(table)} (${keys.map(qi).join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id`, vals);
      if (sel) {
        aliasN = 0; const params = [ins.rows[0].id];
        const json = jsonExpr(table, "b", parseSelect(sel), {}, params);
        res2.push((await c.query(`select ${json} as j from public.${qi(table)} b where b.id = $1`, params)).rows[0].j);
      }
    }
    return res2;
  });
  const accept = String(req.headers["accept"] || "");
  res.writeHead(201, { "Content-Type": "application/json" });
  res.end(sel ? JSON.stringify(accept.includes("vnd.pgrst.object") ? out[0] : out) : "");
}

async function handleRpc(req, res, fn, body) {
  const args = body ? JSON.parse(body) : {};
  const keys = Object.keys(args);
  const params = keys.map((k) => (args[k] !== null && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k]));
  const sql = `select to_jsonb(r) as j from public.${qi(fn)}(${keys.map((k, i) => `${qi(k)} => $${i + 1}`).join(", ")}) r`;
  const { out, retset } = await withUser(async (c) => {
    const rs = await c.query("select bool_or(proretset) as s from pg_proc where proname = $1", [fn]);
    return { out: (await c.query(sql, params)).rows.map((x) => x.j), retset: rs.rows[0]?.s };
  });
  // funciones escalares: to_jsonb(r) envuelve el valor en {fn: valor}
  let result = retset ? out : out[0] ?? null;
  if (!retset) { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify(result && typeof result === "object" && !Array.isArray(result) && Object.keys(result).length === 1 && fn in result ? result[fn] : result)); }
  if (out.length === 1 && out[0] && typeof out[0] === "object" && Object.keys(out[0]).length === 1 && fn in out[0]) result = out[0][fn];
  else if (out.length && out.every((o) => o && typeof o === "object" && Object.keys(o).length === 1 && fn in o)) result = out.map((o) => o[fn]);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(result));
}

http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", async () => {
    const url = new URL(req.url, "http://localhost");
    try {
      if (url.pathname.startsWith("/auth/v1/")) {
        if (url.pathname.endsWith("/.well-known/jwks.json")) { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ keys: [] })); }
        if (url.pathname.endsWith("/user")) { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify(USER)); }
        res.writeHead(200, { "Content-Type": "application/json" }); return res.end("{}");
      }
      if (url.pathname.startsWith("/storage/v1/")) { res.writeHead(404); return res.end("{}"); }
      const m = url.pathname.match(/^\/rest\/v1\/(rpc\/)?([\w]+)$/);
      if (!m) { res.writeHead(404); return res.end("{}"); }
      if (m[1]) return await handleRpc(req, res, m[2], body);
      if (req.method === "GET" || req.method === "HEAD") return await handleTable(req, res, m[2], url);
      if (req.method === "POST") return await handleInsert(req, res, m[2], url, body);
      res.writeHead(200, { "Content-Type": "application/json" }); res.end("[]"); // otras escrituras: no-op
    } catch (e) {
      console.error(req.method, req.url, e.message);
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "PGRST000", message: e.message }));
    }
  });
}).listen(54321, () => console.log("mini-postgrest :54321"));
