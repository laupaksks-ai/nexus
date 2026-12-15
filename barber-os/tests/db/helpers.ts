import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

export const ADMIN_URL = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "../..");

/** Crea una base descartable con el shim de Supabase y todas las migraciones. */
export async function createTestDatabase(name: string): Promise<{ db: Client; url: string }> {
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.query(`create database ${name}`);
  await admin.end();
  const u = new URL(ADMIN_URL!);
  u.pathname = `/${name}`;
  const db = new Client({ connectionString: u.toString() });
  await db.connect();
  await db.query(readFileSync(path.join(root, "tests/db/supabase-shim.sql"), "utf8"));
  const dir = path.join(root, "supabase/migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.query(readFileSync(path.join(dir, file), "utf8"));
  }
  return { db, url: u.toString() };
}

export async function dropTestDatabase(db: Client | undefined, name: string) {
  await db?.end();
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.end();
}

/** Ejecuta `fn` como el usuario dado (o anon si es null) dentro de una transacción. */
export async function as<T>(client: Client, userId: string | null, fn: (c: Client) => Promise<T>): Promise<T> {
  const role = userId ? "authenticated" : "anon";
  await client.query("begin");
  try {
    await client.query(`set local role ${role}`);
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(userId ? { sub: userId, role } : { role })]);
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

export async function createUser(db: Client, email: string): Promise<string> {
  const { rows } = await db.query("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, { full_name: email.split("@")[0] }]);
  return rows[0].id;
}

export async function one<T = Record<string, unknown>>(c: Client, sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await c.query(sql, params);
  return rows[0] as T;
}

export async function count(c: Client, sql: string, params: unknown[] = []): Promise<number> {
  const { rows } = await c.query(sql, params);
  return Number(rows[0].n);
}
