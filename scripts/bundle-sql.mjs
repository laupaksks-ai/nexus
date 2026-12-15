// Concatena supabase/migrations/*.sql (en orden) en supabase/instalar-todo.sql.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const dir = path.resolve(import.meta.dirname, "../supabase/migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const header = [
  "-- NEXUS REPAIR — instalador completo (generado: concatena supabase/migrations en orden).",
  "-- Pegalo en el SQL Editor de un proyecto de Supabase NUEVO. No lo edites a mano:",
  "-- regeneralo con: npm run sql:bundle",
].join("\n");
const body = files.map((f) => `\n-- ═══ ${f} ═══\n${readFileSync(path.join(dir, f), "utf8")}`).join("");
writeFileSync(path.resolve(dir, "../instalar-todo.sql"), `${header}\n${body}`);
console.log(`instalar-todo.sql: ${files.length} migraciones`);
