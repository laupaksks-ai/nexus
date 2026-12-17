// Une las migraciones en supabase/instalar-todo.sql para pegarlas de una vez
// en el SQL Editor de Supabase (proyecto nuevo). Uso: npm run db:bundle
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const dir = path.resolve("supabase/migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const header = `-- KIOSKO NEXUS · instalación completa (generado con npm run db:bundle; no editar a mano)\n-- Pegar entero en Supabase → SQL Editor → Run, en un proyecto nuevo.\n\n`;
const body = files.map((f) => `-- ===== ${f} =====\n${readFileSync(path.join(dir, f), "utf8").trim()}\n`).join("\n");
writeFileSync(path.resolve("supabase/instalar-todo.sql"), header + body);
console.log(`supabase/instalar-todo.sql: ${files.length} migraciones`);
