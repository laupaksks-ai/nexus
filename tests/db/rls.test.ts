/**
 * Tests de integración de la base de datos: migraciones, aislamiento entre
 * organizaciones (RLS), permisos por rol, trazabilidad (anulación en lugar de
 * borrado), motor de alertas, protocolos validados, QR y sincronización
 * idempotente.
 *
 * Requiere un PostgreSQL (>= 15) descartable en TEST_DATABASE_URL, p. ej.
 * postgres://postgres:postgres@localhost:5432/postgres
 * La suite crea y borra su propia base `vetguard_rls_test`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ADMIN_URL = process.env.TEST_DATABASE_URL;
const DB_NAME = "vetguard_rls_test";
const root = path.resolve(import.meta.dirname, "../..");
const d = ADMIN_URL ? describe : describe.skip;

let db: Client;
type Role = "authenticated" | "anon";

async function as<T>(userId: string | null, fn: (c: Client) => Promise<T>, role: Role = "authenticated"): Promise<T> {
  await db.query("begin");
  try {
    await db.query(`set local role ${role}`);
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(userId ? { sub: userId, role } : { role })]);
    const result = await fn(db);
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function createUser(email: string): Promise<string> {
  const { rows } = await db.query("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, { full_name: email.split("@")[0] }]);
  return rows[0].id;
}

async function addMember(orgId: string, userId: string, role: string) {
  await db.query("insert into public.memberships (org_id, user_id, role) values ($1, $2, $3)", [orgId, userId, role]);
}

async function speciesId(orgId: string, code: string): Promise<string> {
  const { rows } = await db.query("select id from public.species where org_id = $1 and code = $2", [orgId, code]);
  return rows[0].id;
}

let admin: string; // admin org A
let outsider: string; // admin org B
let inspector: string; // inspector org A
let viewer: string; // consulta org A
let supervisor: string; // supervisor org A
let orgA: string;
let orgB: string;
let horse: string;

d("VETGUARD — seguridad e integridad de la base de datos", () => {
  beforeAll(async () => {
    const adminClient = new Client({ connectionString: ADMIN_URL });
    await adminClient.connect();
    await adminClient.query(`drop database if exists ${DB_NAME} with (force)`);
    await adminClient.query(`create database ${DB_NAME}`);
    await adminClient.end();

    const url = new URL(ADMIN_URL!);
    url.pathname = `/${DB_NAME}`;
    db = new Client({ connectionString: url.toString() });
    await db.connect();
    await db.query(readFileSync(path.join(root, "tests/db/supabase-shim.sql"), "utf8"));
    const dir = path.join(root, "supabase/migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      await db.query(readFileSync(path.join(dir, file), "utf8"));
    }

    admin = await createUser("admin@a.test");
    outsider = await createUser("otro@b.test");
    inspector = await createUser("inspector@a.test");
    viewer = await createUser("consulta@a.test");
    supervisor = await createUser("supervisor@a.test");

    orgA = await as(admin, async (c) => (await c.query("select public.create_organization('Dependencia A', 'dependencia-a', 'Municipio') id")).rows[0].id);
    orgB = await as(outsider, async (c) => (await c.query("select public.create_organization('Establecimiento B', 'establecimiento-b') id")).rows[0].id);
    await addMember(orgA, inspector, "inspector");
    await addMember(orgA, viewer, "viewer");
    await addMember(orgA, supervisor, "supervisor");

    const sp = await speciesId(orgA, "equine");
    horse = await as(inspector, async (c) =>
      (await c.query("insert into public.animals (org_id, name, species_id, tag_number) values ($1, 'Lucero', $2, 'ab-123') returning id", [orgA, sp])).rows[0].id,
    );
  }, 60_000);

  afterAll(async () => {
    await db?.end();
  });

  it("crea perfil al registrarse, administrador, especies y reglas al crear la organización", async () => {
    const m = await db.query("select role from public.memberships where org_id = $1 and user_id = $2", [orgA, admin]);
    expect(m.rows[0].role).toBe("admin");
    const sp = await db.query("select count(*)::int n from public.species where org_id = $1", [orgA]);
    expect(sp.rows[0].n).toBe(6);
    const rules = await db.query("select count(*)::int n, count(*) filter (where category = 'clinical' and enabled)::int clinical_on from public.alert_rules where org_id = $1", [orgA]);
    expect(rules.rows[0].n).toBe(12);
    expect(rules.rows[0].clinical_on).toBe(0); // criterios clínicos desactivados por defecto
  });

  it("asigna código interno automático y normaliza la caravana", async () => {
    const { rows } = await db.query("select code, tag_number from public.animals where id = $1", [horse]);
    expect(rows[0].code).toBe("VG-0001");
    expect(rows[0].tag_number).toBe("ab-123");
  });

  it("los anónimos no acceden a ningún dato", async () => {
    await expect(as(null, (c) => c.query("select * from public.animals"), "anon")).rejects.toThrow(/permission denied/);
  });

  it("aísla organizaciones: B no ve ni escribe datos de A", async () => {
    const seen = await as(outsider, (c) => c.query("select * from public.animals"));
    expect(seen.rows).toHaveLength(0);
    const spB = await speciesId(orgB, "bovine");
    await expect(as(outsider, (c) => c.query("insert into public.animals (org_id, name, species_id) values ($1, 'intruso', $2)", [orgA, spB]))).rejects.toThrow(
      /row-level security|foreign key/,
    );
    const upd = await as(outsider, (c) => c.query("update public.animals set name = 'hack' where org_id = $1", [orgA]));
    expect(upd.rowCount).toBe(0);
  });

  it("las claves foráneas compuestas impiden referencias cruzadas entre organizaciones", async () => {
    const spB = await speciesId(orgB, "equine");
    await expect(
      as(outsider, (c) => c.query("insert into public.health_events (org_id, animal_id, kind, event_date, created_by) values ($1, $2, 'vaccination', current_date, $3)", [orgB, horse, outsider])),
    ).rejects.toThrow(/foreign key/);
    await expect(as(admin, (c) => c.query("update public.animals set species_id = $1 where id = $2", [spB, horse]))).rejects.toThrow(/foreign key/);
  });

  it("org_id es inmutable", async () => {
    await addMember(orgB, admin, "admin");
    await expect(as(admin, (c) => c.query("update public.animals set org_id = $1 where id = $2", [orgB, horse]))).rejects.toThrow(/org_id_immutable/);
    await db.query("delete from public.memberships where org_id = $1 and user_id = $2", [orgB, admin]);
  });

  it("el rol Consulta solo lee", async () => {
    const r = await as(viewer, (c) => c.query("select id from public.animals"));
    expect(r.rows).toHaveLength(1);
    const sp = await speciesId(orgA, "canine");
    await expect(as(viewer, (c) => c.query("insert into public.animals (org_id, name, species_id) values ($1, 'X', $2)", [orgA, sp]))).rejects.toThrow(/row-level security/);
    const upd = await as(viewer, (c) => c.query("update public.animals set name = 'Y' where id = $1", [horse]));
    expect(upd.rowCount).toBe(0);
    await expect(as(viewer, (c) => c.query("select public.consume_ai_quota($1, 10)", [orgA]))).rejects.toThrow(/forbidden/);
  });

  it("el inspector registra pero no anula, no elimina ni gestiona establecimientos", async () => {
    const ev = await as(inspector, async (c) =>
      (
        await c.query(
          "insert into public.health_events (org_id, animal_id, kind, event_date, product, created_by) values ($1, $2, 'vaccination', current_date, 'Vacuna X', $3) returning id",
          [orgA, horse, inspector],
        )
      ).rows[0].id,
    );
    const upd = await as(inspector, (c) => c.query("update public.health_events set void_reason = 'error', voided_at = now() where id = $1", [ev]));
    expect(upd.rowCount).toBe(0); // la política de update exige rol de gestión
    await expect(as(inspector, (c) => c.query("delete from public.health_events where id = $1", [ev]))).rejects.toThrow(/permission denied/);
    await expect(as(inspector, (c) => c.query("insert into public.establishments (org_id, name) values ($1, 'Campo')", [orgA]))).rejects.toThrow(/row-level security/);
    const del = await as(inspector, (c) => c.query("delete from public.animals where id = $1", [horse]));
    expect(del.rowCount).toBe(0);
    const audit = await as(inspector, (c) => c.query("select * from public.audit_logs"));
    expect(audit.rows).toHaveLength(0);
  });

  it("los tratamientos exigen el profesional que los indicó", async () => {
    await expect(
      as(inspector, (c) => c.query("insert into public.health_events (org_id, animal_id, kind, event_date, created_by) values ($1, $2, 'treatment', current_date, $3)", [orgA, horse, inspector])),
    ).rejects.toThrow(/treatment_requires_prescriber/);
  });

  it("anular conserva el registro, lo vuelve inmutable, cancela sus tareas y queda auditado", async () => {
    const ev = await as(inspector, async (c) =>
      (
        await c.query(
          "insert into public.health_events (org_id, animal_id, kind, event_date, product, next_due_date, created_by) values ($1, $2, 'deworming', current_date, 'Antiparasitario', current_date + 30, $3) returning id",
          [orgA, horse, inspector],
        )
      ).rows[0].id,
    );
    const task = await db.query("select status, kind from public.tasks where origin_id = $1", [ev]);
    expect(task.rows[0]).toEqual({ status: "pending", kind: "deworming" });

    await as(supervisor, (c) => c.query("update public.health_events set voided_at = now(), void_reason = 'Carga duplicada' where id = $1", [ev]));
    const after = await db.query("select voided_by from public.health_events where id = $1", [ev]);
    expect(after.rows[0].voided_by).toBe(supervisor);
    const t2 = await db.query("select status from public.tasks where origin_id = $1", [ev]);
    expect(t2.rows[0].status).toBe("cancelled");
    await expect(as(supervisor, (c) => c.query("update public.health_events set product = 'otro' where id = $1", [ev]))).rejects.toThrow(/record_voided/);

    const audit = await as(supervisor, (c) => c.query("select changes from public.audit_logs where entity_type = 'health_events' and entity_id = $1 and action = 'update'", [ev]));
    expect(audit.rows[0].changes.void_reason).toEqual([null, "Carga duplicada"]);
  });

  it("un animal con historial no puede eliminarse (solo darse de baja)", async () => {
    await expect(as(admin, (c) => c.query("delete from public.animals where id = $1", [horse]))).rejects.toThrow(/foreign key/);
    await expect(as(inspector, (c) => c.query("update public.animals set archived_at = now(), archived_reason = 'x' where id = $1", [horse]))).rejects.toThrow(/forbidden/);
  });

  it("caravana y microchip son únicos por organización (detección de duplicados)", async () => {
    const sp = await speciesId(orgA, "equine");
    await expect(as(inspector, (c) => c.query("insert into public.animals (org_id, species_id, tag_number) values ($1, $2, 'AB-123')", [orgA, sp]))).rejects.toThrow(/duplicate key/);
  });

  it("la inspección con seguimiento genera tarea y los códigos de caso son correlativos", async () => {
    const ins = await as(inspector, async (c) =>
      (
        await c.query(
          "insert into public.inspections (org_id, animal_id, body_condition, general_state, follow_up_required, follow_up_date) values ($1, $2, 2.5, 'fair', true, current_date + 2) returning id, species_id",
          [orgA, horse],
        )
      ).rows[0],
    );
    expect(ins.species_id).toBe(await speciesId(orgA, "equine"));
    const t = await db.query("select kind, due_date = current_date + 2 as ok from public.tasks where origin_id = $1", [ins.id]);
    expect(t.rows[0]).toEqual({ kind: "follow_up", ok: true });

    const codes = await as(inspector, async (c) => {
      const a = await c.query("insert into public.incidents (org_id, title, animal_id) values ($1, 'Cojera', $2) returning code", [orgA, horse]);
      const b = await c.query("insert into public.incidents (org_id, title, animal_id) values ($1, 'Herida', $2) returning code", [orgA, horse]);
      return [a.rows[0].code, b.rows[0].code];
    });
    expect(codes).toEqual(["CASO-0001", "CASO-0002"]);
    await expect(as(inspector, (c) => c.query("delete from public.incidents where org_id = $1", [orgA]))).rejects.toThrow(/permission denied/);
  });

  it("sincronización sin conexión idempotente: el mismo client_uuid no duplica", async () => {
    const uuid = "6f1b2c3d-0000-4000-8000-000000000001";
    await as(inspector, (c) => c.query("insert into public.animal_notes (org_id, animal_id, body, client_uuid) values ($1, $2, 'obs', $3)", [orgA, horse, uuid]));
    await expect(as(inspector, (c) => c.query("insert into public.animal_notes (org_id, animal_id, body, client_uuid) values ($1, $2, 'obs', $3)", [orgA, horse, uuid]))).rejects.toThrow(
      /duplicate key/,
    );
  });

  it("reglas clínicas: no se activan sin revisión veterinaria y solo las edita un administrador", async () => {
    await expect(as(admin, (c) => c.query("update public.alert_rules set enabled = true where org_id = $1 and key = 'repeated_incidents'", [orgA]))).rejects.toThrow(
      /clinical_rule_requires_review/,
    );
    const sup = await as(supervisor, (c) => c.query("update public.alert_rules set enabled = false where org_id = $1 and key = 'task_overdue'", [orgA]));
    expect(sup.rowCount).toBe(0);
    await as(admin, (c) =>
      c.query(
        "update public.alert_rules set enabled = true, params = '{\"count\": 2, \"days\": 90}', reviewed_by_name = 'Vet', reviewed_license = 'MP 1', reviewed_at = now() where org_id = $1 and key = 'repeated_incidents'",
        [orgA],
      ),
    );
    const open = await as(viewer, async (c) => {
      await c.query("select public.refresh_alerts($1, true)", [orgA]);
      return (await c.query("select rule_key, severity from public.alerts where status = 'open' order by rule_key")).rows;
    });
    expect(open.map((r) => r.rule_key)).toContain("repeated_incidents");
    expect(open.map((r) => r.rule_key)).toContain("followup_due");

    // cambiar parámetros invalida la revisión y desactiva la regla
    await as(admin, (c) => c.query("update public.alert_rules set params = '{\"count\": 1, \"days\": 90}' where org_id = $1 and key = 'repeated_incidents'", [orgA]));
    const r = await db.query("select enabled, reviewed_by_name from public.alert_rules where org_id = $1 and key = 'repeated_incidents'", [orgA]);
    expect(r.rows[0]).toEqual({ enabled: false, reviewed_by_name: null });
  });

  it("las alertas se resuelven solas cuando deja de cumplirse la condición", async () => {
    await as(inspector, (c) => c.query("update public.tasks set status = 'done' where org_id = $1 and kind = 'follow_up'", [orgA]));
    const rows = await as(inspector, async (c) => {
      await c.query("select public.refresh_alerts($1, true)", [orgA]);
      return (await c.query("select status, auto_resolved from public.alerts where rule_key = 'followup_due'")).rows;
    });
    expect(rows[0]).toEqual({ status: "resolved", auto_resolved: true });
  });

  it("solo protocolos validados por un administrador generan tareas", async () => {
    const sp = await speciesId(orgA, "equine");
    const p = await as(supervisor, async (c) =>
      (await c.query("insert into public.protocols (org_id, name, species_id, kind, interval_days) values ($1, 'Control equino', $2, 'vet_control', 180) returning id", [orgA, sp])).rows[0].id,
    );
    await expect(as(supervisor, (c) => c.query("select public.generate_protocol_tasks($1)", [p]))).rejects.toThrow(/protocol_not_validated/);
    await expect(
      as(supervisor, (c) => c.query("update public.protocols set status = 'validated', validated_by_name = 'Vet', validated_license = 'MP', validated_at = now() where id = $1", [p])),
    ).rejects.toThrow(/validation_requires_admin/);
    await as(admin, (c) => c.query("update public.protocols set status = 'validated', validated_by_name = 'Vet', validated_license = 'MP', validated_at = now() where id = $1", [p]));
    const n = await as(supervisor, async (c) => (await c.query("select public.generate_protocol_tasks($1) n", [p])).rows[0].n);
    expect(n).toBe(1);
    const again = await as(supervisor, async (c) => (await c.query("select public.generate_protocol_tasks($1) n", [p])).rows[0].n);
    expect(again).toBe(0); // no duplica tareas pendientes
    // editar un protocolo validado lo devuelve a borrador
    await as(supervisor, (c) => c.query("update public.protocols set interval_days = 90 where id = $1", [p]));
    const s = await db.query("select status from public.protocols where id = $1", [p]);
    expect(s.rows[0].status).toBe("draft");
  });

  it("el QR solo resuelve para miembros y se puede rotar", async () => {
    const { rows } = await db.query("select qr_token from public.animals where id = $1", [horse]);
    const token = rows[0].qr_token;
    const mine = await as(viewer, (c) => c.query("select * from public.resolve_qr($1)", [token]));
    expect(mine.rows[0].animal_id).toBe(horse);
    const foreign = await as(outsider, (c) => c.query("select * from public.resolve_qr($1)", [token]));
    expect(foreign.rows).toHaveLength(0);
    // un update común no cambia el token
    await as(inspector, (c) => c.query("update public.animals set qr_token = gen_random_uuid() where id = $1", [horse]));
    expect((await db.query("select qr_token from public.animals where id = $1", [horse])).rows[0].qr_token).toBe(token);
    await expect(as(inspector, (c) => c.query("select public.rotate_animal_qr($1)", [horse]))).rejects.toThrow(/forbidden/);
    const fresh = await as(supervisor, async (c) => (await c.query("select public.rotate_animal_qr($1) t", [horse])).rows[0].t);
    expect(fresh).not.toBe(token);
  });

  it("nunca queda una organización sin administrador", async () => {
    await expect(as(admin, (c) => c.query("delete from public.memberships where org_id = $1 and user_id = $2", [orgA, admin]))).rejects.toThrow(/last_admin/);
    const r = await as(supervisor, (c) => c.query("update public.memberships set role = 'admin' where org_id = $1 and user_id = $2", [orgA, supervisor]));
    expect(r.rowCount).toBe(0);
  });

  it("cuota diaria de IA", async () => {
    const left = await as(inspector, async (c) => (await c.query("select public.consume_ai_quota($1, 2) n", [orgA])).rows[0].n);
    expect(left).toBe(1);
    await as(inspector, (c) => c.query("select public.consume_ai_quota($1, 2)", [orgA]));
    await expect(as(inspector, (c) => c.query("select public.consume_ai_quota($1, 2)", [orgA]))).rejects.toThrow(/ai_daily_limit/);
  });

  it("la organización de demostración se crea con datos ficticios marcados", async () => {
    const demoUser = await createUser("demo@demo.test");
    const org = await as(demoUser, async (c) => (await c.query("select public.create_demo_organization() id")).rows[0].id);
    const o = await db.query("select is_demo, name from public.organizations where id = $1", [org]);
    expect(o.rows[0].is_demo).toBe(true);
    expect(o.rows[0].name).toMatch(/ficticia/);
    const counts = await as(demoUser, async (c) =>
      (
        await c.query(
          "select (select count(*) from public.animals)::int animals, (select count(*) from public.incidents)::int incidents, (select count(*) from public.alerts where status = 'open')::int alerts",
        )
      ).rows[0],
    );
    expect(counts.animals).toBe(36);
    expect(counts.incidents).toBe(6);
    expect(counts.alerts).toBeGreaterThan(0);
    await expect(as(demoUser, (c) => c.query("select public.create_demo_organization()"))).rejects.toThrow(/demo_exists/);

    const summary = await as(demoUser, async (c) => (await c.query("select public.dashboard_summary($1) s", [org])).rows[0].s);
    expect(summary.animals_total).toBe(36);
    expect(summary.by_species).toHaveLength(6);
    expect(summary.incidents_active).toBeGreaterThan(0);
    expect(summary.activity).toHaveLength(12);
    const est = await as(demoUser, async (c) => (await c.query("select * from public.establishment_stats($1)", [org])).rows);
    expect(est).toHaveLength(4);
    expect(est.reduce((s: number, r: { animals: string }) => s + Number(r.animals), 0)).toBe(36);
    const stats = await as(demoUser, async (c) => (await c.query("select public.statistics_summary($1, current_date - 365, current_date) s", [org])).rows[0].s);
    expect(stats.totals.animals).toBe(36);
    expect(stats.totals.incidents).toBe(6);
    expect(stats.monthly.length).toBeGreaterThanOrEqual(12);
    expect(stats.species.reduce((s: number, r: { animals: number }) => s + r.animals, 0)).toBe(36);
    expect(Array.isArray(stats.top_signs)).toBe(true);
    await expect(as(demoUser, (c) => c.query("select public.statistics_summary($1, current_date, current_date - 1)", [org]))).rejects.toThrow(/invalid_range/);
    const stranger = await createUser("stranger@demo.test");
    await expect(as(stranger, (c) => c.query("select public.dashboard_summary($1)", [org]))).rejects.toThrow(/forbidden/);
    await expect(as(stranger, (c) => c.query("select public.statistics_summary($1, current_date - 30, current_date)", [org]))).rejects.toThrow(/forbidden/);
  });
});
