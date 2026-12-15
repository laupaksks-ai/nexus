// Genera src/types/database.ts a partir del esquema real: aplica las migraciones
// en una base descartable de TEST_DATABASE_URL e introspecciona el esquema public.
// Uso: TEST_DATABASE_URL=postgres://... npm run db:types
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const ADMIN_URL = process.env.TEST_DATABASE_URL;
if (!ADMIN_URL) {
  console.error("Definí TEST_DATABASE_URL (Postgres descartable).");
  process.exit(1);
}
const root = path.resolve(import.meta.dirname, "..");
const DB = "nexus_types_gen";

const admin = new pg.Client({ connectionString: ADMIN_URL });
await admin.connect();
await admin.query(`drop database if exists ${DB} with (force)`);
await admin.query(`create database ${DB}`);
await admin.end();

const url = new URL(ADMIN_URL);
url.pathname = `/${DB}`;
const db = new pg.Client({ connectionString: url.toString() });
await db.connect();
await db.query("set client_min_messages = warning");
await db.query(readFileSync(path.join(root, "tests/db/supabase-shim.sql"), "utf8"));
const dir = path.join(root, "supabase/migrations");
for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await db.query(readFileSync(path.join(dir, f), "utf8"));

const SCALARS = {
  uuid: "string", text: "string", varchar: "string", bpchar: "string", citext: "string", date: "string", time: "string",
  timestamptz: "string", timestamp: "string", interval: "string", inet: "string", bytea: "string",
  int2: "number", int4: "number", int8: "number", float4: "number", float8: "number", numeric: "number",
  bool: "boolean", json: "Json", jsonb: "Json", void: "undefined", record: "Json",
};
const tsType = (udt) => {
  if (udt.startsWith("_")) return `${tsType(udt.slice(1))}[]`;
  return SCALARS[udt] ?? "unknown";
};
const q = (s) => JSON.stringify(s);

// Listas cerradas de valores de CHECK (col = ANY (ARRAY['a'::text, ...])) o col IN (...)
const checks = await db.query(`
  select cl.relname tbl, a.attname col, pg_get_constraintdef(c.oid) def
  from pg_constraint c join pg_class cl on cl.oid = c.conrelid join pg_namespace n on n.oid = cl.relnamespace
  join pg_attribute a on a.attrelid = cl.oid and a.attnum = c.conkey[1]
  where n.nspname = 'public' and c.contype = 'c' and array_length(c.conkey, 1) = 1`);
const literalUnions = new Map();
for (const r of checks.rows) {
  const m = r.def.match(/^CHECK \(\(\w+ = ANY \(ARRAY\[(.+)\]\)\)\)$/);
  if (!m) continue;
  const values = [...m[1].matchAll(/'([^']*)'::text/g)].map((x) => x[1]);
  if (values.length) literalUnions.set(`${r.tbl}.${r.col}`, values.map(q).join(" | "));
}

const cols = await db.query(`
  select c.table_name, c.column_name, c.udt_name, c.is_nullable = 'YES' nullable, c.column_default is not null has_default,
         c.is_generated = 'ALWAYS' generated, c.is_identity = 'YES' identity, t.table_type
  from information_schema.columns c join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
  where c.table_schema = 'public' order by c.table_name, c.ordinal_position`);
const relations = new Map();
for (const r of cols.rows) {
  if (!relations.has(r.table_name)) relations.set(r.table_name, { view: r.table_type === "VIEW", cols: [] });
  relations.get(r.table_name).cols.push(r);
}

const fks = await db.query(`
  select c.conname, src.relname src, dst.relname dst,
    array(select attname from unnest(c.conkey) with ordinality k(n, i) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n order by k.i)::text[] cols,
    array(select attname from unnest(c.confkey) with ordinality k(n, i) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n order by k.i)::text[] refcols,
    exists (select 1 from pg_constraint u where u.conrelid = c.conrelid and u.contype in ('u', 'p') and u.conkey::int[] @> c.conkey::int[] and u.conkey::int[] <@ c.conkey::int[]) one
  from pg_constraint c join pg_class src on src.oid = c.conrelid join pg_class dst on dst.oid = c.confrelid
  join pg_namespace n on n.oid = src.relnamespace join pg_namespace dn on dn.oid = dst.relnamespace
  where c.contype = 'f' and n.nspname = 'public' and dn.nspname = 'public' order by c.conname`);

const fns = await db.query(`
  select p.proname, p.proargnames::text[] proargnames, p.proargmodes::text[] proargmodes, p.pronargdefaults, p.proretset,
        array(select tt.typname from unnest(p.proargtypes::oid[]) with ordinality t(oid, i) join pg_type tt on tt.oid = t.oid order by t.i)::text[] in_udts,
    array(select tt.typname from unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) with ordinality t(oid, i) join pg_type tt on tt.oid = t.oid order by t.i)::text[] all_udts,
    rt.typname::text ret
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_type rt on rt.oid = p.prorettype
  where n.nspname = 'public' and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute')) and rt.typname <> 'trigger'
  order by p.proname`);
await db.end();
const cleanup = new pg.Client({ connectionString: ADMIN_URL });
await cleanup.connect();
await cleanup.query(`drop database if exists ${DB} with (force)`);
await cleanup.end();

const colType = (table, c) => literalUnions.get(`${table}.${c.column_name}`) ?? tsType(c.udt_name);
const out = [];
out.push("// Generado por scripts/gen-db-types.mjs a partir de supabase/migrations. No editar a mano.");
out.push("// Regenerar: TEST_DATABASE_URL=postgres://... npm run db:types");
out.push("");
out.push("export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];");
out.push("");
out.push("export type Database = {");
out.push('  __InternalSupabase: { PostgrestVersion: "12" };');
out.push("  public: {");
for (const kind of ["Tables", "Views"]) {
  out.push(`    ${kind}: {`);
  for (const [name, rel] of relations) {
    if (rel.view !== (kind === "Views")) continue;
    out.push(`      ${name}: {`);
    out.push("        Row: {");
    for (const c of rel.cols) out.push(`          ${c.column_name}: ${colType(name, c)}${c.nullable ? " | null" : ""};`);
    out.push("        };");
    if (!rel.view) {
      out.push("        Insert: {");
      for (const c of rel.cols) {
        if (c.generated) out.push(`          ${c.column_name}?: never;`);
        else out.push(`          ${c.column_name}${c.nullable || c.has_default || c.identity ? "?" : ""}: ${colType(name, c)}${c.nullable ? " | null" : ""};`);
      }
      out.push("        };");
      out.push("        Update: {");
      for (const c of rel.cols) {
        if (c.generated) out.push(`          ${c.column_name}?: never;`);
        else out.push(`          ${c.column_name}?: ${colType(name, c)}${c.nullable ? " | null" : ""};`);
      }
      out.push("        };");
    }
    out.push("        Relationships: [");
    for (const fk of fks.rows.filter((f) => f.src === name)) {
      out.push(
        `          { foreignKeyName: ${q(fk.conname)}; columns: ${JSON.stringify(fk.cols)}; isOneToOne: ${fk.one}; referencedRelation: ${q(fk.dst)}; referencedColumns: ${JSON.stringify(fk.refcols)} },`,
      );
    }
    out.push("        ];");
    out.push("      };");
  }
  out.push("    };");
}
out.push("    Functions: {");
for (const f of fns.rows) {
  const names = f.proargnames ?? [];
  const modes = f.proargmodes ?? names.map(() => "i");
  const inputs = [];
  const outputs = [];
  names.forEach((n, i) => {
    if (modes[i] === "i" || modes[i] === "b") inputs.push({ n, udt: f.all_udts[i] });
    if (modes[i] === "t" || modes[i] === "o" || modes[i] === "b") outputs.push({ n, udt: f.all_udts[i] });
  });
  if (!f.proargnames) f.in_udts.forEach((udt, i) => inputs.push({ n: `arg${i}`, udt }));
  const firstOptional = inputs.length - f.pronargdefaults;
  const args = inputs.length
    ? `{ ${inputs.map((a, i) => `${a.n}${i >= firstOptional ? "?" : ""}: ${relations.has(a.udt) ? "Json" : tsType(a.udt)} | null`).join("; ")} }`
    : "Record<PropertyKey, never>";
  let ret;
  if (outputs.length) ret = `{ ${outputs.map((o) => `${o.n}: ${tsType(o.udt)} | null`).join("; ")} }`;
  else if (relations.has(f.ret)) ret = `Database["public"]["Tables"][${q(f.ret)}]["Row"]`;
  else ret = tsType(f.ret);
  if (f.proretset) ret = `${ret.includes("|") && !ret.startsWith("{") ? `(${ret})` : ret}[]`;
  out.push(`      ${f.proname}: { Args: ${args}; Returns: ${ret} };`);
}
out.push("    };");
out.push("    Enums: { [_ in never]: never };");
out.push("    CompositeTypes: { [_ in never]: never };");
out.push("  };");
out.push("};");
out.push("");
out.push('type PublicSchema = Database["public"];');
out.push('export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"];');
out.push('export type TablesInsert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"];');
out.push('export type TablesUpdate<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Update"];');
out.push('export type Views<T extends keyof PublicSchema["Views"]> = PublicSchema["Views"][T]["Row"];');
out.push('export type FunctionReturns<T extends keyof PublicSchema["Functions"]> = PublicSchema["Functions"][T]["Returns"];');
out.push("");
writeFileSync(path.join(root, "src/types/database.ts"), out.join("\n"));
console.log(`database.ts: ${relations.size} tablas/vistas, ${fns.rows.length} funciones, ${literalUnions.size} listas de valores`);
