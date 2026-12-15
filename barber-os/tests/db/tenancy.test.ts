/**
 * Tests de integración de la base de datos de BARBER OS sobre PostgreSQL real:
 * migraciones, alta de barberías, aislamiento entre tenants (RLS + FKs
 * compuestas), permisos por rol, doble reserva (secuencial y concurrente),
 * inmutabilidad de cobros y auditoría, suscripciones y planes, invitaciones,
 * protección del último dueño, paridad de la matriz de permisos y métricas.
 *
 * Requiere un PostgreSQL (>= 15) descartable en TEST_DATABASE_URL, p. ej.
 *   postgres://postgres:postgres@localhost:5432/postgres
 * La suite crea y borra su propia base `barber_os_test`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PERMISSIONS, ROLES } from "@/lib/auth/permissions";

const ADMIN_URL = process.env.TEST_DATABASE_URL;
const DB_NAME = "barber_os_test";
const root = path.resolve(import.meta.dirname, "../..");
const d = ADMIN_URL ? describe : describe.skip;

let db: Client;
let dbUrl: string;

/** Ejecuta `fn` como el usuario dado (JWT simulado) dentro de una transacción. */
async function as<T>(userId: string | null, fn: (c: Client) => Promise<T>, client: Client = db): Promise<T> {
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

async function createUser(email: string): Promise<string> {
  const { rows } = await db.query("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, { full_name: email.split("@")[0] }]);
  return rows[0].id;
}

async function one<T = Record<string, unknown>>(c: Client, sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await c.query(sql, params);
  return rows[0] as T;
}

async function count(c: Client, sql: string, params: unknown[] = []): Promise<number> {
  const { rows } = await c.query(sql, params);
  return Number(rows[0].n);
}

// Actores
let ownerA: string, managerA: string, receptionA: string, barberA: string, barber2A: string;
let ownerB: string, stranger: string, superAdmin: string;
// Datos
let tenantA: string, tenantB: string;
let empOwnerA: string, empBarberA: string, empBarber2A: string, empB: string;
let serviceA: string, serviceB: string, customerA: string, customerB: string;

const tomorrowAt = (h: number, m = 0) => {
  const t = new Date();
  t.setUTCDate(t.getUTCDate() + 1);
  t.setUTCHours(h, m, 0, 0);
  return t.toISOString();
};

d("BARBER OS — base de datos", () => {
  beforeAll(async () => {
    const admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`drop database if exists ${DB_NAME} with (force)`);
    await admin.query(`create database ${DB_NAME}`);
    await admin.end();

    const url = new URL(ADMIN_URL!);
    url.pathname = `/${DB_NAME}`;
    dbUrl = url.toString();
    db = new Client({ connectionString: dbUrl });
    await db.connect();
    await db.query(readFileSync(path.join(root, "tests/db/supabase-shim.sql"), "utf8"));
    const dir = path.join(root, "supabase/migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      await db.query(readFileSync(path.join(dir, file), "utf8"));
    }

    ownerA = await createUser("owner@a.test");
    managerA = await createUser("manager@a.test");
    receptionA = await createUser("recepcion@a.test");
    barberA = await createUser("barbero@a.test");
    barber2A = await createUser("barbero2@a.test");
    ownerB = await createUser("owner@b.test");
    stranger = await createUser("nadie@c.test");
    superAdmin = await createUser("root@barberos.test");
    await db.query("insert into public.platform_admins (user_id) values ($1)", [superAdmin]);

    tenantA = (await as(ownerA, (c) => one<{ id: string }>(c, "select public.create_tenant('Barbería A', 'barberia-a', '+5491111111111') as id"))).id;
    tenantB = (await as(ownerB, (c) => one<{ id: string }>(c, "select public.create_tenant('Barbería B', 'barberia-b', null, null, null, 'America/Argentina/Cordoba', false) as id"))).id;

    // Equipo de A mediante invitaciones reales.
    for (const [user, email, role] of [
      [managerA, "manager@a.test", "manager"],
      [receptionA, "recepcion@a.test", "receptionist"],
      [barberA, "barbero@a.test", "barber"],
      [barber2A, "barbero2@a.test", "barber"],
    ] as const) {
      const token = (await as(ownerA, (c) => one<{ t: string }>(c, "select public.create_invitation($1, $2, $3) as t", [tenantA, email, role]))).t;
      await as(user, (c) => c.query("select public.accept_invitation($1)", [token]));
    }

    await as(ownerA, async (c) => {
      empOwnerA = (await one<{ id: string }>(c, "select id from public.employees where tenant_id = $1 and user_id = $2", [tenantA, ownerA])).id;
      empBarberA = (await one<{ id: string }>(c, "insert into public.employees (tenant_id, user_id, display_name, commission_rate) values ($1, $2, 'Barbero Uno', 40) returning id", [tenantA, barberA])).id;
      empBarber2A = (await one<{ id: string }>(c, "insert into public.employees (tenant_id, user_id, display_name) values ($1, $2, 'Barbero Dos') returning id", [tenantA, barber2A])).id;
      serviceA = (await one<{ id: string }>(c, "insert into public.services (tenant_id, name, duration_min, price) values ($1, 'Corte', 40, 9000) returning id", [tenantA])).id;
      customerA = (await one<{ id: string }>(c, "insert into public.customers (tenant_id, full_name, phone) values ($1, 'Cliente A', '+5491100001111') returning id", [tenantA])).id;
      await c.query("insert into public.working_hours (tenant_id, employee_id, weekday, start_time, end_time) select $1, $2, d, '10:00', '20:00' from generate_series(0, 6) d", [tenantA, empBarberA]);
    });
    await as(ownerB, async (c) => {
      empB = (await one<{ id: string }>(c, "insert into public.employees (tenant_id, display_name) values ($1, 'Barbero B') returning id", [tenantB])).id;
      serviceB = (await one<{ id: string }>(c, "insert into public.services (tenant_id, name, duration_min, price) values ($1, 'Corte B', 30, 7000) returning id", [tenantB])).id;
      customerB = (await one<{ id: string }>(c, "insert into public.customers (tenant_id, full_name, phone) values ($1, 'Cliente B', '+5491100002222') returning id", [tenantB])).id;
      await c.query(
        "insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at) values ($1, $2, $3, $4, $5)",
        [tenantB, customerB, empB, serviceB, tomorrowAt(15)],
      );
      await c.query("insert into public.payments (tenant_id, customer_id, employee_id, method, amount) values ($1, $2, $3, 'cash', 7000)", [tenantB, customerB, empB]);
    });
  }, 60_000);

  afterAll(async () => {
    await db?.end();
    const admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`drop database if exists ${DB_NAME} with (force)`);
    await admin.end();
  });

  describe("alta de barbería", () => {
    it("crea owner, suscripción de prueba con el plan por defecto y ficha de barbero", async () => {
      await as(ownerA, async (c) => {
        const m = await one<{ role: string }>(c, "select role from public.memberships where tenant_id = $1 and user_id = $2", [tenantA, ownerA]);
        expect(m.role).toBe("owner");
        const s = await one<{ status: string; plan_code: string; trial_ends_at: Date }>(c, "select * from public.tenant_access_status($1)", [tenantA]);
        expect(s.status).toBe("trial");
        expect(s.plan_code).toBe("start");
        const days = (new Date(s.trial_ends_at).getTime() - Date.now()) / 86_400_000;
        expect(days).toBeGreaterThan(13);
        expect(days).toBeLessThanOrEqual(14);
        expect(empOwnerA).toBeTruthy();
      });
    });

    it("rechaza slug repetido, zona horaria inválida y usuarios anónimos", async () => {
      await expect(as(stranger, (c) => c.query("select public.create_tenant('Otra', 'barberia-a')"))).rejects.toThrow(/slug_taken/);
      await expect(as(stranger, (c) => c.query("select public.create_tenant('Otra', 'otra-barberia', null, null, null, 'Marte/Olympus')"))).rejects.toThrow();
      await expect(as(null, (c) => c.query("select public.create_tenant('Anon', 'anon-barberia')"))).rejects.toThrow(/permission denied|not_authenticated/);
    });

    it("no permite insertar tenants ni membresías directamente", async () => {
      await expect(as(stranger, (c) => c.query("insert into public.tenants (name, slug) values ('X', 'xx-yy')"))).rejects.toThrow(/row-level security/);
      await expect(as(stranger, (c) => c.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'owner')", [tenantA, stranger]))).rejects.toThrow(/row-level security/);
    });
  });

  describe("aislamiento entre barberías", () => {
    const tables = ["tenants", "memberships", "services", "employees", "employee_services", "working_hours", "breaks", "customers", "appointments", "appointment_events", "payments", "subscriptions", "audit_logs", "invitations", "notifications"];

    it.each(tables)("el dueño de A no ve filas de B en %s", async (table) => {
      const col = table === "tenants" ? "id" : "tenant_id";
      const n = await as(ownerA, (c) => count(c, `select count(*) as n from public.${table} where ${col} = $1`, [tenantB]));
      expect(n).toBe(0);
    });

    it("un usuario sin barbería no ve nada", async () => {
      for (const table of tables) {
        const n = await as(stranger, (c) => count(c, `select count(*) as n from public.${table}`));
        expect(n, table).toBe(0);
      }
    });

    it("anon no puede leer tablas de negocio pero sí el catálogo de planes", async () => {
      await expect(as(null, (c) => c.query("select * from public.customers"))).rejects.toThrow(/permission denied/);
      const plans = await as(null, (c) => count(c, "select count(*) as n from public.plans"));
      expect(plans).toBe(3);
    });

    it("no permite escribir en otra barbería", async () => {
      await expect(as(ownerA, (c) => c.query("insert into public.services (tenant_id, name, duration_min, price) values ($1, 'Intruso', 30, 1)", [tenantB]))).rejects.toThrow(/row-level security/);
      const upd = await as(ownerA, (c) => c.query("update public.services set price = 1 where tenant_id = $1", [tenantB]));
      expect(upd.rowCount).toBe(0);
      const upd2 = await as(ownerA, (c) => c.query("update public.tenants set name = 'Hackeada' where id = $1", [tenantB]));
      expect(upd2.rowCount).toBe(0);
    });

    it("las FKs compuestas impiden referenciar entidades de otra barbería", async () => {
      // Turno en A con el cliente de B (UUID conocido): debe fallar.
      await expect(
        as(ownerA, (c) => c.query("insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at) values ($1, $2, $3, $4, $5)", [tenantA, customerB, empBarberA, serviceA, tomorrowAt(18)])),
      ).rejects.toThrow(/foreign key/);
      await expect(
        as(ownerA, (c) => c.query("insert into public.employee_services (tenant_id, employee_id, service_id) values ($1, $2, $3)", [tenantA, empBarberA, serviceB])),
      ).rejects.toThrow(/foreign key/);
    });

    it("tenant_id es inmutable", async () => {
      // Un usuario miembro de ambas barberías tampoco puede mover filas.
      await db.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'owner')", [tenantB, ownerA]);
      try {
        await expect(as(ownerA, (c) => c.query("update public.customers set tenant_id = $1 where id = $2", [tenantB, customerA]))).rejects.toThrow(/tenant_id_immutable/);
      } finally {
        await db.query("delete from public.memberships where tenant_id = $1 and user_id = $2", [tenantB, ownerA]);
      }
    });

    it("el Super Admin ve barberías y suscripciones pero NO clientes, turnos ni cobros", async () => {
      await as(superAdmin, async (c) => {
        expect(await count(c, "select count(*) as n from public.tenants")).toBe(2);
        expect(await count(c, "select count(*) as n from public.subscriptions")).toBe(2);
        expect(await count(c, "select count(*) as n from public.customers")).toBe(0);
        expect(await count(c, "select count(*) as n from public.appointments")).toBe(0);
        expect(await count(c, "select count(*) as n from public.payments")).toBe(0);
      });
    });
  });

  describe("permisos por rol", () => {
    it("la matriz de TypeScript es idéntica a role_permissions", async () => {
      const { rows } = await db.query<{ role: string; permission: string }>("select role::text, permission from public.role_permissions");
      const fromDb = new Set(rows.map((r) => `${r.role}|${r.permission}`));
      const fromTs = new Set(Object.entries(PERMISSIONS).flatMap(([perm, roles]) => roles.map((r) => `${r}|${perm}`)));
      expect([...fromTs].sort()).toEqual([...fromDb].sort());
      const { rows: perms } = await db.query<{ code: string }>("select code from public.permissions");
      expect(perms.map((p) => p.code).sort()).toEqual(Object.keys(PERMISSIONS).sort());
      expect(ROLES.length).toBe(4);
    });

    it("recepción no puede editar la barbería, servicios ni horarios", async () => {
      const u = await as(receptionA, (c) => c.query("update public.tenants set name = 'X' where id = $1", [tenantA]));
      expect(u.rowCount).toBe(0);
      await expect(as(receptionA, (c) => c.query("insert into public.services (tenant_id, name, duration_min, price) values ($1, 'Nuevo', 30, 1)", [tenantA]))).rejects.toThrow(/row-level security/);
      await expect(as(receptionA, (c) => c.query("insert into public.working_hours (tenant_id, employee_id, weekday, start_time, end_time) values ($1, $2, 1, '09:00', '10:00')", [tenantA, empBarber2A]))).rejects.toThrow(/row-level security/);
    });

    it("recepción gestiona turnos de cualquier barbero y clientes", async () => {
      await as(receptionA, async (c) => {
        const r = await c.query(
          "insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at) values ($1, $2, $3, $4, $5) returning id, price, ends_at",
          [tenantA, customerA, empBarber2A, serviceA, tomorrowAt(12)],
        );
        expect(Number(r.rows[0].price)).toBe(9000); // precio tomado del servicio
        await c.query("insert into public.customers (tenant_id, full_name, phone) values ($1, 'Nuevo Cliente', '+5491100003333')", [tenantA]);
      });
    });

    it("el barbero solo ve y gestiona su agenda y sus clientes", async () => {
      // Turno del barbero 1, creado por él mismo.
      await as(barberA, (c) =>
        c.query("insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at) values ($1, $2, $3, $4, $5)", [tenantA, customerA, empBarberA, serviceA, tomorrowAt(10)]),
      );
      // No puede crear turnos para otro barbero.
      await expect(
        as(barberA, (c) => c.query("insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at) values ($1, $2, $3, $4, $5)", [tenantA, customerA, empBarber2A, serviceA, tomorrowAt(16)])),
      ).rejects.toThrow(/row-level security/);
      await as(barberA, async (c) => {
        const all = await c.query<{ employee_id: string }>("select employee_id from public.appointments");
        expect(all.rows.length).toBeGreaterThan(0);
        expect(all.rows.every((r) => r.employee_id === empBarberA)).toBe(true);
        // Ve al cliente que atiende…
        expect(await count(c, "select count(*) as n from public.customers where id = $1", [customerA])).toBe(1);
        // …pero no al resto de la base de clientes.
        expect(await count(c, "select count(*) as n from public.customers where full_name = 'Nuevo Cliente'")).toBe(0);
      });
      // El barbero 2 no ve los turnos del barbero 1.
      const n = await as(barber2A, (c) => count(c, "select count(*) as n from public.appointments where employee_id = $1", [empBarberA]));
      expect(n).toBe(0);
    });

    it("el barbero no ve cobros ajenos ni la facturación total", async () => {
      await as(receptionA, (c) => c.query("insert into public.payments (tenant_id, customer_id, employee_id, method, amount) values ($1, $2, $3, 'cash', 9000)", [tenantA, customerA, empBarber2A]));
      await as(barberA, (c) => c.query("insert into public.payments (tenant_id, customer_id, employee_id, method, amount) values ($1, $2, $3, 'debit_card', 9000)", [tenantA, customerA, empBarberA]));
      const seen = await as(barberA, (c) => count(c, "select count(*) as n from public.payments"));
      expect(seen).toBe(1); // solo el que cargó él
      const all = await as(managerA, (c) => count(c, "select count(*) as n from public.payments"));
      expect(all).toBe(2);
    });

    it("nadie puede registrar un cobro a nombre de otro usuario", async () => {
      await expect(
        as(receptionA, (c) => c.query("insert into public.payments (tenant_id, method, amount, created_by) values ($1, 'cash', 100, $2)", [tenantA, ownerA])),
      ).rejects.toThrow(/row-level security/);
    });

    it("el manager no puede invitar ni ascender a dueños ni a otros managers", async () => {
      await expect(as(managerA, (c) => c.query("select public.create_invitation($1, 'x@a.test', 'owner')", [tenantA]))).rejects.toThrow(/role_above_own/);
      await expect(as(managerA, (c) => c.query("select public.create_invitation($1, 'x@a.test', 'manager')", [tenantA]))).rejects.toThrow(/role_above_own/);
      const m = await as(ownerA, (c) => one<{ id: string }>(c, "select id from public.memberships where user_id = $1", [barberA]));
      await expect(as(managerA, (c) => c.query("select public.set_member_role($1, 'owner')", [m.id]))).rejects.toThrow(/role_above_own/);
      // Sí puede invitar recepción.
      await as(managerA, (c) => c.query("select public.create_invitation($1, 'nueva@a.test', 'receptionist')", [tenantA]));
    });

    it("barbero y recepción no pueden invitar ni ver invitaciones", async () => {
      await expect(as(barberA, (c) => c.query("select public.create_invitation($1, 'x@a.test', 'barber')", [tenantA]))).rejects.toThrow(/forbidden/);
      expect(await as(receptionA, (c) => count(c, "select count(*) as n from public.invitations"))).toBe(0);
    });
  });

  describe("doble reserva", () => {
    it("rechaza un turno superpuesto para el mismo barbero", async () => {
      await as(ownerA, (c) =>
        c.query("insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at) values ($1, $2, $3, $4, $5)", [tenantA, customerA, empOwnerA, serviceA, tomorrowAt(13)]),
      );
      await expect(
        as(ownerA, (c) => c.query("insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at) values ($1, $2, $3, $4, $5)", [tenantA, customerA, empOwnerA, serviceA, tomorrowAt(13, 20)])),
      ).rejects.toThrow(/appointments_no_overlap/);
    });

    it("permite turnos contiguos, en otro barbero, o tras cancelar", async () => {
      await as(ownerA, async (c) => {
        await c.query("insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at) values ($1, $2, $3, $4, $5)", [tenantA, customerA, empOwnerA, serviceA, tomorrowAt(13, 40)]);
        await c.query("insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at) values ($1, $2, $3, $4, $5)", [tenantA, customerA, empBarber2A, serviceA, tomorrowAt(13)]);
        await c.query("update public.appointments set status = 'cancelled' where employee_id = $1 and starts_at = $2", [empOwnerA, tomorrowAt(13)]);
        await c.query("insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at) values ($1, $2, $3, $4, $5)", [tenantA, customerA, empOwnerA, serviceA, tomorrowAt(13)]);
        const ev = await one<{ cancelled_at: Date | null }>(c, "select cancelled_at from public.appointments where employee_id = $1 and starts_at = $2 and status = 'cancelled'", [empOwnerA, tomorrowAt(13)]);
        expect(ev.cancelled_at).not.toBeNull();
      });
    });

    it("con dos conexiones simultáneas, solo una reserva gana", async () => {
      const c1 = new Client({ connectionString: dbUrl });
      const c2 = new Client({ connectionString: dbUrl });
      await Promise.all([c1.connect(), c2.connect()]);
      try {
        const insert = (c: Client) =>
          as(
            receptionA,
            async (cl) => {
              await cl.query("insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at) values ($1, $2, $3, $4, $5)", [tenantA, customerA, empBarber2A, serviceA, tomorrowAt(17)]);
              await cl.query("select pg_sleep(0.2)"); // mantiene la transacción abierta
            },
            c,
          );
        const results = await Promise.allSettled([insert(c1), insert(c2)]);
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
        expect(String(rejected.reason)).toMatch(/appointments_no_overlap/);
      } finally {
        await Promise.all([c1.end(), c2.end()]);
      }
      const n = await count(db, "select count(*) as n from public.appointments where employee_id = $1 and starts_at = $2", [empBarber2A, tomorrowAt(17)]);
      expect(n).toBe(1);
    });

    it("los horarios de trabajo de un barbero no se superponen", async () => {
      await expect(
        as(ownerA, (c) => c.query("insert into public.working_hours (tenant_id, employee_id, weekday, start_time, end_time) values ($1, $2, 1, '19:00', '21:00')", [tenantA, empBarberA])),
      ).rejects.toThrow(/conflicting key value|exclusion/);
    });
  });

  describe("trazabilidad", () => {
    it("los cobros no se pueden modificar ni borrar", async () => {
      const upd = as(managerA, (c) => c.query("update public.payments set amount = 1 where tenant_id = $1", [tenantA]));
      await expect(upd).rejects.toThrow(/permission denied/);
      await expect(db.query("update public.payments set amount = 1 where tenant_id = $1", [tenantA])).rejects.toThrow(/audit_immutable/);
    });

    it("cada cambio de turno queda en appointment_events y audit_logs", async () => {
      await as(ownerA, async (c) => {
        const a = await one<{ id: string }>(c, "select id from public.appointments where employee_id = $1 and status = 'cancelled' limit 1", [empOwnerA]);
        const ev = await c.query<{ event: string }>("select event from public.appointment_events where appointment_id = $1 order by id", [a.id]);
        expect(ev.rows.map((r) => r.event)).toEqual(["created", "status_changed"]);
        const logs = await count(c, "select count(*) as n from public.audit_logs where entity = 'appointments' and entity_id = $1", [a.id]);
        expect(logs).toBe(2);
        const actor = await one<{ actor_id: string }>(c, "select actor_id from public.audit_logs where entity = 'appointments' and entity_id = $1 order by id limit 1", [a.id]);
        expect(actor.actor_id).toBe(ownerA);
      });
    });

    it("la auditoría es inmutable incluso para el administrador de la base", async () => {
      await expect(db.query("delete from public.audit_logs")).rejects.toThrow(/audit_immutable/);
    });

    it("barbero y recepción no leen la auditoría", async () => {
      expect(await as(barberA, (c) => count(c, "select count(*) as n from public.audit_logs"))).toBe(0);
      expect(await as(receptionA, (c) => count(c, "select count(*) as n from public.audit_logs"))).toBe(0);
      expect(await as(managerA, (c) => count(c, "select count(*) as n from public.audit_logs"))).toBeGreaterThan(0);
    });
  });

  describe("suscripciones y planes", () => {
    it("un tenant no puede activarse ni cambiar su plan", async () => {
      const r = await as(ownerA, (c) => c.query("update public.subscriptions set status = 'active' where tenant_id = $1", [tenantA]));
      expect(r.rowCount).toBe(0);
      const p = await as(ownerA, (c) => c.query("update public.plans set price = 1"));
      expect(p.rowCount).toBe(0);
    });

    it("el Super Admin puede cambiar precios y suspender (y queda auditado)", async () => {
      await as(superAdmin, async (c) => {
        await c.query("update public.plans set price = 15900 where code = 'start'");
        await c.query("update public.subscriptions set status = 'suspended', suspended_at = now() where tenant_id = $1", [tenantB]);
      });
      const log = await count(db, "select count(*) as n from public.audit_logs where entity = 'subscriptions' and actor_id = $1", [superAdmin]);
      expect(log).toBe(1);
      // Los datos de la barbería suspendida se conservan.
      expect(await count(db, "select count(*) as n from public.customers where tenant_id = $1", [tenantB])).toBe(1);
      await db.query("update public.subscriptions set status = 'trial', suspended_at = null where tenant_id = $1", [tenantB]);
    });

    it("el barbero no ve los datos de facturación pero sí el estado de acceso", async () => {
      expect(await as(barberA, (c) => count(c, "select count(*) as n from public.subscriptions"))).toBe(0);
      const s = await as(barberA, (c) => one<{ status: string }>(c, "select status from public.tenant_access_status($1)", [tenantA]));
      expect(s.status).toBe("trial");
      const none = await as(stranger, (c) => c.query("select * from public.tenant_access_status($1)", [tenantA]));
      expect(none.rowCount).toBe(0);
    });
  });

  describe("invitaciones y membresías", () => {
    it("una invitación no se puede usar con otro correo ni dos veces", async () => {
      const token = (await as(ownerA, (c) => one<{ t: string }>(c, "select public.create_invitation($1, 'invitado@a.test', 'barber') as t", [tenantA]))).t;
      await expect(as(stranger, (c) => c.query("select public.accept_invitation($1)", [token]))).rejects.toThrow(/invitation_email_mismatch/);
      const invited = await createUser("invitado@a.test");
      await as(invited, (c) => c.query("select public.accept_invitation($1)", [token]));
      await expect(as(invited, (c) => c.query("select public.accept_invitation($1)", [token]))).rejects.toThrow(/invitation_invalid/);
      // El token se guarda solo como hash.
      const raw = await count(db, "select count(*) as n from public.invitations where encode(token_hash, 'hex') = $1", [token]);
      expect(raw).toBe(0);
    });

    it("la barbería nunca queda sin dueño", async () => {
      const m = await as(ownerB, (c) => one<{ id: string }>(c, "select id from public.memberships where tenant_id = $1 and user_id = $2", [tenantB, ownerB]));
      await expect(as(ownerB, (c) => c.query("select public.remove_member($1)", [m.id]))).rejects.toThrow(/last_owner/);
    });

    it("un miembro puede salir de la barbería por su cuenta", async () => {
      const leaver = await createUser("temporal@a.test");
      const token = (await as(ownerA, (c) => one<{ t: string }>(c, "select public.create_invitation($1, 'temporal@a.test', 'barber') as t", [tenantA]))).t;
      await as(leaver, (c) => c.query("select public.accept_invitation($1)", [token]));
      const m = await as(leaver, (c) => one<{ id: string }>(c, "select id from public.memberships where user_id = $1", [leaver]));
      await as(leaver, (c) => c.query("select public.remove_member($1)", [m.id]));
      expect(await as(leaver, (c) => count(c, "select count(*) as n from public.tenants"))).toBe(0);
    });
  });

  describe("panel", () => {
    it("calcula métricas reales y oculta importes sin permiso de finanzas", async () => {
      const today = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
      const plus2 = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
      const owner = await as(ownerA, (c) => one<{ s: Record<string, Record<string, unknown>> }>(c, "select public.dashboard_summary($1, $2::date, $3::date) as s", [tenantA, today, plus2]));
      expect(owner.s.can_view_money).toBe(true);
      expect(Number(owner.s.range.revenue)).toBe(18000);
      expect(Number(owner.s.range.cancelled)).toBe(1);
      expect(Number(owner.s.range.available_minutes)).toBeGreaterThan(0);

      const barber = await as(barberA, (c) => one<{ s: Record<string, Record<string, unknown> | boolean> }>(c, "select public.dashboard_summary($1, $2::date, $3::date) as s", [tenantA, today, plus2]));
      expect(barber.s.can_view_money).toBe(false);
      expect(barber.s.scoped_to_own).toBe(true);
      const range = barber.s.range as Record<string, unknown>;
      expect(range.revenue).toBeNull();
      expect(Number(range.appointments)).toBe(1);
      expect(Number(range.active_staff)).toBe(1);
    });

    it("rechaza rangos inválidos y barberías ajenas", async () => {
      await expect(as(ownerA, (c) => c.query("select public.dashboard_summary($1, '2026-01-10', '2026-01-01')", [tenantA]))).rejects.toThrow(/invalid_range/);
      await expect(as(ownerA, (c) => c.query("select public.dashboard_summary($1, '2026-01-01', '2026-01-10')", [tenantB]))).rejects.toThrow(/forbidden/);
    });

    it("la barbería demo queda separada y marcada", async () => {
      const demo = await as(stranger, (c) => one<{ id: string }>(c, "select public.create_demo_tenant() as id"));
      await expect(as(stranger, (c) => c.query("select public.create_demo_tenant()"))).rejects.toThrow(/demo_exists/);
      await as(stranger, async (c) => {
        const t = await one<{ is_demo: boolean }>(c, "select is_demo from public.tenants where id = $1", [demo.id]);
        expect(t.is_demo).toBe(true);
        expect(await count(c, "select count(*) as n from public.appointments where tenant_id = $1", [demo.id])).toBeGreaterThan(50);
        // El owner no puede “desmarcar” la demo.
        await c.query("update public.tenants set is_demo = false where id = $1", [demo.id]);
        expect((await one<{ is_demo: boolean }>(c, "select is_demo from public.tenants where id = $1", [demo.id])).is_demo).toBe(true);
      });
      // Nadie más la ve.
      expect(await as(ownerA, (c) => count(c, "select count(*) as n from public.customers where tenant_id = $1", [demo.id]))).toBe(0);
    });
  });
});
