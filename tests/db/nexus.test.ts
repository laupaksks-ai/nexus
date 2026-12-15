/**
 * Integración de base de datos de NEXUS REPAIR: migraciones, aislamiento entre
 * negocios (RLS), permisos granulares por rol, reparaciones, stock, pagos
 * parciales, ganancias, caja, ventas, compras, suscripción vencida y auditoría.
 *
 * Requiere un PostgreSQL (>= 15) descartable en TEST_DATABASE_URL, p. ej.
 * postgres://postgres:postgres@localhost:5432/postgres
 * La suite crea y borra su propia base `nexus_db_test`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { REPAIR_STATUSES, transitionAllowed } from "@/modules/repairs/status";
import { normalizePhone, toWhatsAppNumber } from "@/lib/phone";
import { TEMPLATE_VARIABLES } from "@/modules/automations/template";

const ADMIN_URL = process.env.TEST_DATABASE_URL;
const DB_NAME = "nexus_db_test";
const root = path.resolve(import.meta.dirname, "../..");
const d = ADMIN_URL ? describe : describe.skip;

let db: Client;

/** Ejecuta fn como el usuario dado (rol authenticated + JWT simulado) dentro de una transacción. */
async function as<T>(userId: string | null, fn: (c: Client) => Promise<T>, role: "authenticated" | "anon" | "service_role" = "authenticated"): Promise<T> {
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

async function one<T = Record<string, unknown>>(userId: string, sql: string, params: unknown[] = []): Promise<T> {
  return as(userId, async (c) => (await c.query(sql, params)).rows[0] as T);
}

async function createUser(email: string): Promise<string> {
  const { rows } = await db.query("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, { full_name: email.split("@")[0] }]);
  return rows[0].id;
}

async function addMember(tenantId: string, userId: string, roleKey: string) {
  await db.query(
    "insert into public.tenant_members (tenant_id, user_id, role_id) values ($1, $2, (select id from public.roles where key = $3 and tenant_id is null))",
    [tenantId, userId, roleKey],
  );
}

async function method(tenantId: string, kind: string): Promise<string> {
  const { rows } = await db.query("select id from public.payment_methods where tenant_id = $1 and kind = $2", [tenantId, kind]);
  return rows[0].id;
}

let owner: string;
let admin: string;
let tech: string;
let recep: string;
let accountant: string;
let outsider: string;
let tenantA: string;
let tenantB: string;
let customerA: string;
let productA: string;

async function newCustomer(userId: string, tenant: string, name: string, phone?: string): Promise<string> {
  return (await one<{ id: string }>(userId, "insert into public.customers (tenant_id, full_name, phone) values ($1, $2, $3) returning id", [tenant, name, phone ?? null])).id;
}

async function newOrder(userId: string, tenant: string, customer: string, order: Record<string, unknown> = {}): Promise<string> {
  const r = await one<{ id: string }>(userId, "select public.create_repair_order($1, $2, null, $3, $4) id", [
    tenant,
    customer,
    { brand: "Samsung", model: "A52", color: "Negro", imei: "35-123456-789012-3" },
    { reported_issue: "No carga", ...order },
  ]);
  return r.id;
}

async function setPrices(userId: string, order: string, quoted: number | null, final: number | null) {
  await as(userId, async (c) => c.query("update public.repair_orders set quoted_price = $2, final_price = $3 where id = $1", [order, quoted, final]));
}

async function moveTo(userId: string, order: string, ...statuses: string[]) {
  for (const s of statuses) await as(userId, async (c) => c.query("select public.change_repair_status($1, $2)", [order, s]));
}

d("NEXUS REPAIR — base de datos", () => {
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
    await db.query("set client_min_messages = warning");
    await db.query(readFileSync(path.join(root, "tests/db/supabase-shim.sql"), "utf8"));
    const dir = path.join(root, "supabase/migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      await db.query(readFileSync(path.join(dir, file), "utf8"));
    }

    owner = await createUser("owner@a.test");
    admin = await createUser("admin@a.test");
    tech = await createUser("tecnico@a.test");
    recep = await createUser("recepcion@a.test");
    accountant = await createUser("contador@a.test");
    outsider = await createUser("otro@b.test");

    tenantA = (await one<{ id: string }>(owner, "select public.create_tenant('Servicio A', 'servicio-a', '351 555-0000', 'Córdoba') id")).id;
    tenantB = (await one<{ id: string }>(outsider, "select public.create_tenant('Servicio B', 'servicio-b') id")).id;
    // El plan de prueba (Pro) admite 5 usuarios: propietario + 4.
    await addMember(tenantA, admin, "admin");
    await addMember(tenantA, tech, "technician");
    await addMember(tenantA, recep, "receptionist");
    await addMember(tenantA, accountant, "accountant");

    customerA = await newCustomer(recep, tenantA, "Juana Pérez", "+54 9 351 555-1234");
    productA = (
      await one<{ id: string }>(admin, "insert into public.products (tenant_id, sku, name, purchase_price, sale_price, stock, min_stock) values ($1, 'BAT-A52', 'Batería A52', 10000, 25000, 5, 2) returning id", [tenantA])
    ).id;
  }, 60_000);

  afterAll(async () => {
    await db?.end();
  });

  // ── Alta del negocio ─────────────────────────────────────────────────────
  describe("alta del negocio", () => {
    it("crea propietario, prueba gratuita de 7 días y datos por defecto", async () => {
      const m = await db.query("select r.key from public.tenant_members m join public.roles r on r.id = m.role_id where m.tenant_id = $1 and m.user_id = $2", [tenantA, owner]);
      expect(m.rows[0].key).toBe("owner");
      const s = await db.query("select status, round(extract(epoch from (access_until - now())) / 86400) days, p.code from public.subscriptions s join public.subscription_plans p on p.id = s.plan_id where tenant_id = $1", [tenantA]);
      expect(s.rows[0]).toMatchObject({ status: "trialing", code: "pro" });
      expect(Number(s.rows[0].days)).toBe(7);
      const counts = await db.query(
        "select (select count(*) from public.categories where tenant_id = $1)::int cats, (select count(*) from public.payment_methods where tenant_id = $1)::int methods, (select count(*) from public.warranty_policies where tenant_id = $1 and is_default)::int policies",
        [tenantA],
      );
      expect(counts.rows[0]).toEqual({ cats: 11, methods: 4, policies: 1 });
      expect((await one<{ a: string }>(owner, "select public.tenant_access($1) a", [tenantA])).a).toBe("full");
    });

    it("la matriz de permisos de la base coincide con la del servidor", async () => {
      const { rows } = await db.query(
        "select r.key role, rp.permission_key perm from public.role_permissions rp join public.roles r on r.id = rp.role_id where r.tenant_id is null",
      );
      const db_ = new Set(rows.map((r) => `${r.role}|${r.perm}`));
      const ts = new Set(Object.entries(PERMISSIONS).flatMap(([perm, roles]) => (roles as readonly string[]).map((role) => `${role}|${perm}`)));
      expect([...db_].sort()).toEqual([...ts].sort());
      const perms = await db.query("select key from public.permissions");
      expect(perms.rows.map((r) => r.key).sort()).toEqual(Object.keys(PERMISSIONS).sort());
    });

    it("normalize_phone de SQL coincide con normalizePhone de TypeScript", async () => {
      const samples = ["+54 9 351 555-1234", "0351 15 555-1234", "0054 9 11 4444-5555", "011 15 4444-5555", "02954 15 40-1234", "3515551234", "4555", "", "abc"];
      for (const s of samples) {
        const { rows } = await db.query("select public.normalize_phone($1) v", [s]);
        expect(rows[0].v, s).toBe(normalizePhone(s));
      }
    });
  });

  // ── Aislamiento entre negocios ───────────────────────────────────────────
  describe("aislamiento entre negocios", () => {
    it("los anónimos no acceden a ningún dato", async () => {
      await expect(as(null, async (c) => c.query("select * from public.customers"), "anon")).rejects.toThrow(/permission denied/);
      await expect(as(null, async (c) => c.query("select * from public.repair_orders"), "anon")).rejects.toThrow(/permission denied/);
    });

    it("otro negocio no ve clientes, órdenes, productos ni el negocio", async () => {
      await newOrder(recep, tenantA, customerA);
      const r = await one<Record<string, number>>(
        outsider,
        "select (select count(*) from public.customers where tenant_id = $1)::int c, (select count(*) from public.repair_orders where tenant_id = $1)::int o, (select count(*) from public.products where tenant_id = $1)::int p, (select count(*) from public.tenants where id = $1)::int t, (select count(*) from public.tenant_members where tenant_id = $1)::int m",
        [tenantA],
      );
      expect(r).toEqual({ c: 0, o: 0, p: 0, t: 0, m: 0 });
    });

    it("otro negocio no puede escribir en el negocio ajeno, ni por API ni por funciones", async () => {
      const order = await newOrder(recep, tenantA, customerA);
      await expect(as(outsider, async (c) => c.query("insert into public.customers (tenant_id, full_name) values ($1, 'Intruso')", [tenantA]))).rejects.toThrow(/row-level security/);
      await expect(newOrder(outsider, tenantA, customerA)).rejects.toThrow(/forbidden/);
      await expect(as(outsider, async (c) => c.query("select public.add_repair_part($1, $2, 1)", [order, productA]))).rejects.toThrow(/forbidden/);
      await expect(as(outsider, async (c) => c.query("select public.change_repair_status($1, 'diagnosing')", [order]))).rejects.toThrow(/forbidden/);
      await expect(as(outsider, async (c) => c.query("select public.register_payment($1, 100, $2)", [order, await method(tenantB, "cash")]))).rejects.toThrow(/forbidden/);
      await expect(as(outsider, async (c) => c.query("select public.finance_summary($1, now() - interval '1 day', now())", [tenantA]))).rejects.toThrow(/forbidden/);
      const upd = await as(outsider, async (c) => c.query("update public.repair_orders set notes = 'hack' where id = $1", [order]));
      expect(upd.rowCount).toBe(0);
      const del = await as(outsider, async (c) => c.query("delete from public.customers where id = $1", [customerA]));
      expect(del.rowCount).toBe(0);
    });

    it("no se pueden mezclar referencias de otro negocio", async () => {
      const customerB = await newCustomer(outsider, tenantB, "Cliente B");
      // Orden en A apuntando a un cliente de B
      await expect(newOrder(recep, tenantA, customerB)).rejects.toThrow(/invalid_reference/);
      // Repuesto de B en una orden de A
      const productB = (await one<{ id: string }>(outsider, "insert into public.products (tenant_id, name, stock) values ($1, 'Pantalla B', 3) returning id", [tenantB])).id;
      const order = await newOrder(recep, tenantA, customerA);
      await expect(as(recep, async (c) => c.query("select public.add_repair_part($1, $2, 1)", [order, productB]))).rejects.toThrow(/invalid_reference/);
    });

    it("una cookie o un id de negocio ajeno no da acceso: my_tenants solo devuelve membresías propias", async () => {
      const r = await as(outsider, async (c) => c.query("select t from public.my_tenants('repairs:read') t"));
      expect(r.rows.map((x) => x.t)).toEqual([tenantB]);
    });
  });

  // ── Permisos por rol ─────────────────────────────────────────────────────
  describe("permisos por rol", () => {
    it("el técnico gestiona reparaciones pero no ve finanzas ni crea clientes", async () => {
      const order = await newOrder(tech, tenantA, customerA);
      expect(order).toBeTruthy();
      await expect(as(tech, async (c) => c.query("insert into public.customers (tenant_id, full_name) values ($1, 'X Y')", [tenantA]))).rejects.toThrow(/row-level security/);
      const p = await as(tech, async (c) => c.query("select count(*)::int n from public.payments"));
      expect(p.rows[0].n).toBe(0);
      await expect(as(tech, async (c) => c.query("select public.finance_summary($1, now() - interval '1 day', now())", [tenantA]))).rejects.toThrow(/forbidden/);
      await expect(as(tech, async (c) => c.query("select public.register_payment($1, 100, $2)", [order, await method(tenantA, "cash")]))).rejects.toThrow(/forbidden/);
      await expect(as(tech, async (c) => c.query("select public.create_invitation($1, 'x@y.test', (select id from public.roles where key = 'technician'))", [tenantA]))).rejects.toThrow(/forbidden/);
    });

    it("recepción registra clientes y pagos, pero no anula pagos, no ajusta stock ni ve ganancias", async () => {
      const order = await newOrder(recep, tenantA, customerA);
      await setPrices(recep, order, 5000, null);
      const pay = await one<{ id: string }>(recep, "select public.register_payment($1, 1000, $2) id", [order, await method(tenantA, "transfer")]);
      await expect(as(recep, async (c) => c.query("select public.void_payment($1, 'error de carga')", [pay.id]))).rejects.toThrow(/forbidden/);
      await expect(as(recep, async (c) => c.query("select public.adjust_stock($1, 3, 'conteo')", [productA]))).rejects.toThrow(/forbidden/);
      await expect(as(recep, async (c) => c.query("select public.finance_summary($1, now() - interval '1 day', now())", [tenantA]))).rejects.toThrow(/forbidden/);
    });

    it("el contador ve finanzas y auditoría pero no modifica reparaciones", async () => {
      const order = await newOrder(recep, tenantA, customerA);
      await expect(as(accountant, async (c) => c.query("select public.change_repair_status($1, 'diagnosing')", [order]))).rejects.toThrow(/forbidden/);
      const upd = await as(accountant, async (c) => c.query("update public.repair_orders set notes = 'x' where id = $1", [order]));
      expect(upd.rowCount).toBe(0);
      const summary = await one<{ s: Record<string, number> }>(accountant, "select public.finance_summary($1, now() - interval '1 day', now() + interval '1 day') s", [tenantA]);
      expect(summary.s).toHaveProperty("estimated_profit");
      const audit = await as(accountant, async (c) => c.query("select count(*)::int n from public.audit_logs where tenant_id = $1", [tenantA]));
      expect(audit.rows[0].n).toBeGreaterThan(0);
      const techAudit = await as(tech, async (c) => c.query("select count(*)::int n from public.audit_logs"));
      expect(techAudit.rows[0].n).toBe(0);
    });

    it("nadie escala privilegios por encima de su rol y siempre queda un propietario", async () => {
      const ownerRole = (await db.query("select id from public.roles where key = 'owner' and tenant_id is null")).rows[0].id;
      // Un administrador no puede hacerse propietario ni tocar al propietario
      await expect(as(admin, async (c) => c.query("update public.tenant_members set role_id = $3 where tenant_id = $1 and user_id = $2", [tenantA, admin, ownerRole]))).rejects.toThrow(/forbidden_rank/);
      await expect(as(admin, async (c) => c.query("delete from public.tenant_members where tenant_id = $1 and user_id = $2", [tenantA, owner]))).rejects.toThrow(/forbidden_rank/);
      // El técnico no puede cambiarse el rol
      const upd = await as(tech, async (c) => c.query("update public.tenant_members set role_id = $3 where tenant_id = $1 and user_id = $2", [tenantA, tech, ownerRole]));
      expect(upd.rowCount).toBe(0);
      // El único propietario no puede irse
      await expect(as(owner, async (c) => c.query("delete from public.tenant_members where tenant_id = $1 and user_id = $2", [tenantA, owner]))).rejects.toThrow(/last_owner/);
    });

    it("las columnas derivadas no se pueden modificar directamente", async () => {
      const order = await newOrder(recep, tenantA, customerA);
      await expect(as(owner, async (c) => c.query("update public.repair_orders set amount_paid = 99999 where id = $1", [order]))).rejects.toThrow(/permission denied/);
      await expect(as(owner, async (c) => c.query("update public.repair_orders set status = 'delivered' where id = $1", [order]))).rejects.toThrow(/permission denied/);
      await expect(as(owner, async (c) => c.query("update public.products set stock = 1000 where id = $1", [productA]))).rejects.toThrow(/permission denied/);
      await expect(as(owner, async (c) => c.query("insert into public.payments (tenant_id, amount, method_id) values ($1, 10, $2)", [tenantA, await method(tenantA, "cash")]))).rejects.toThrow(/permission denied/);
      await expect(as(owner, async (c) => c.query("delete from public.stock_movements"))).rejects.toThrow(/permission denied/);
      await expect(as(owner, async (c) => c.query("delete from public.audit_logs"))).rejects.toThrow(/permission denied/);
    });
  });

  // ── Reparaciones ─────────────────────────────────────────────────────────
  describe("reparaciones", () => {
    it("numera las órdenes por negocio, guarda el dispositivo e inicia el historial", async () => {
      const order = await newOrder(recep, tenantA, customerA);
      const o = await one<{ order_number: string; status: string; imei: string; warranty_days: number; contact_phone: string }>(
        recep,
        "select o.order_number, o.status, d.imei, o.warranty_days, o.contact_phone from public.repair_orders o join public.devices d on d.id = o.device_id where o.id = $1",
        [order],
      );
      expect(o.order_number).toMatch(/^OT-\d{6}$/);
      expect(o.status).toBe("received");
      expect(o.imei).toBe("351234567890123");
      expect(o.warranty_days).toBe(30);
      expect(o.contact_phone).toBe("+54 9 351 555-1234");
      const h = await as(recep, async (c) => c.query("select to_status from public.repair_status_history where repair_order_id = $1", [order]));
      expect(h.rows.map((r) => r.to_status)).toEqual(["received"]);

      const bOrder = await newOrder(outsider, tenantB, await newCustomer(outsider, tenantB, "Otro Cliente"));
      const nb = await one<{ order_number: string }>(outsider, "select order_number from public.repair_orders where id = $1", [bOrder]);
      expect(nb.order_number).toBe("OT-000001");
    });

    it("valida las transiciones de estado y registra el historial", async () => {
      const order = await newOrder(tech, tenantA, customerA);
      await expect(moveTo(tech, order, "quote_sent")).rejects.toThrow(/quote_required/);
      await expect(moveTo(tech, order, "delivered")).rejects.toThrow(/invalid_transition/);
      await expect(moveTo(tech, order, "canceled")).rejects.toThrow(/use_cancel/);
      await moveTo(tech, order, "diagnosing");
      await setPrices(tech, order, 30000, null);
      await moveTo(tech, order, "quote_sent", "awaiting_approval", "repairing");
      const o = await one<{ quote_approved_at: string | null }>(tech, "select quote_approved_at from public.repair_orders where id = $1", [order]);
      expect(o.quote_approved_at).not.toBeNull();
      const h = await as(tech, async (c) => c.query("select from_status, to_status from public.repair_status_history where repair_order_id = $1 order by id", [order]));
      expect(h.rows.map((r) => r.to_status)).toEqual(["received", "diagnosing", "quote_sent", "awaiting_approval", "repairing"]);
    });

    it("no entrega sin importe final ni con saldo pendiente, salvo autorización registrada", async () => {
      const order = await newOrder(recep, tenantA, customerA);
      await moveTo(tech, order, "diagnosing", "repairing", "testing", "ready");
      await expect(moveTo(recep, order, "delivered")).rejects.toThrow(/final_price_required/);
      await setPrices(recep, order, 20000, 20000);
      await expect(moveTo(recep, order, "delivered")).rejects.toThrow(/delivery_requires_payment/);
      // Recepción no puede autorizar deuda
      await expect(as(recep, async (c) => c.query("select public.change_repair_status($1, 'delivered', null, true)", [order]))).rejects.toThrow(/debt_not_authorized/);
      // Pago parcial y luego el administrador autoriza la entrega con deuda
      await as(recep, async (c) => c.query("select public.register_payment($1, 15000, $2)", [order, await method(tenantA, "cash")]));
      await as(admin, async (c) => c.query("select public.change_repair_status($1, 'delivered', 'Paga el resto el viernes', true)", [order]));
      const o = await one<{ status: string; amount_paid: string; delivered_with_debt_by: string }>(admin, "select status, amount_paid, delivered_with_debt_by from public.repair_orders where id = $1", [order]);
      expect(o).toMatchObject({ status: "delivered", amount_paid: "15000.00", delivered_with_debt_by: admin });
      // Garantía creada automáticamente
      const w = await one<{ days: number; status: string }>(admin, "select round(extract(epoch from ends_at - starts_at) / 86400)::int days, status from public.warranties where repair_order_id = $1", [order]);
      expect(w).toEqual({ days: 30, status: "active" });
      // La orden cerrada no admite cambios de importes
      await expect(setPrices(admin, order, 20000, 1)).rejects.toThrow(/repair_locked/);
    });

    it("entrega normal con pago completo", async () => {
      const order = await newOrder(recep, tenantA, customerA);
      await setPrices(recep, order, 10000, 12000);
      await moveTo(tech, order, "repairing", "ready");
      await as(recep, async (c) => c.query("select public.register_payment($1, 12000, $2)", [order, await method(tenantA, "card")]));
      await moveTo(recep, order, "delivered");
      const o = await one<{ status: string }>(recep, "select status from public.repair_orders where id = $1", [order]);
      expect(o.status).toBe("delivered");
    });

    it("eliminación controlada: con motivo, sin pagos, y queda en auditoría", async () => {
      const order = await newOrder(recep, tenantA, customerA);
      await expect(as(recep, async (c) => c.query("select public.delete_repair_order($1, 'carga duplicada')", [order]))).rejects.toThrow(/forbidden/);
      await expect(as(admin, async (c) => c.query("select public.delete_repair_order($1, '')", [order]))).rejects.toThrow(/reason_required/);
      await as(admin, async (c) => c.query("select public.delete_repair_order($1, 'carga duplicada')", [order]));
      const a = await db.query("select metadata from public.audit_logs where entity = 'repair_orders' and entity_id = $1 and action = 'delete'", [order]);
      expect(a.rows[0].metadata.reason).toBe("carga duplicada");
    });
  });

  // ── Inventario ───────────────────────────────────────────────────────────
  describe("inventario", () => {
    it("usar un repuesto descuenta stock, calcula el costo y es auditable; quitarlo lo devuelve", async () => {
      const order = await newOrder(tech, tenantA, customerA);
      const before = Number((await db.query("select stock from public.products where id = $1", [productA])).rows[0].stock);
      const part = (await one<{ id: string }>(tech, "select public.add_repair_part($1, $2, 2) id", [order, productA])).id;
      let p = await db.query("select stock from public.products where id = $1", [productA]);
      expect(Number(p.rows[0].stock)).toBe(before - 2);
      let o = await db.query("select parts_cost from public.repair_orders where id = $1", [order]);
      expect(o.rows[0].parts_cost).toBe("20000.00");
      const mv = await db.query("select kind, quantity, balance_after from public.stock_movements where reference_id = $1", [part]);
      expect(mv.rows[0]).toMatchObject({ kind: "repair_use", quantity: "-2.00", balance_after: String((before - 2).toFixed(2)) });

      await as(tech, async (c) => c.query("select public.remove_repair_part($1)", [part]));
      p = await db.query("select stock from public.products where id = $1", [productA]);
      expect(Number(p.rows[0].stock)).toBe(before);
      o = await db.query("select parts_cost from public.repair_orders where id = $1", [order]);
      expect(o.rows[0].parts_cost).toBe("0.00");
      await expect(as(tech, async (c) => c.query("select public.remove_repair_part($1)", [part]))).rejects.toThrow(/already_reverted/);
    });

    it("no permite usar más stock del disponible", async () => {
      const order = await newOrder(tech, tenantA, customerA);
      await expect(as(tech, async (c) => c.query("select public.add_repair_part($1, $2, 999)", [order, productA]))).rejects.toThrow(/insufficient_stock/);
    });

    it("cancelar una orden revierte el stock de forma controlada", async () => {
      const order = await newOrder(tech, tenantA, customerA);
      const before = Number((await db.query("select stock from public.products where id = $1", [productA])).rows[0].stock);
      await as(tech, async (c) => c.query("select public.add_repair_part($1, $2, 1)", [order, productA]));
      await as(tech, async (c) => c.query("select public.add_repair_part($1, null, 1, 5000, 'Flex de carga (proveedor externo)', 2000)", [order]));
      await expect(as(tech, async (c) => c.query("select public.cancel_repair_order($1, '')", [order]))).rejects.toThrow(/reason_required/);
      await as(tech, async (c) => c.query("select public.cancel_repair_order($1, 'El cliente no aceptó el presupuesto', true)", [order]));
      const p = await db.query("select stock from public.products where id = $1", [productA]);
      expect(Number(p.rows[0].stock)).toBe(before);
      const o = await db.query("select status, canceled_reason, parts_cost from public.repair_orders where id = $1", [order]);
      expect(o.rows[0]).toMatchObject({ status: "canceled", canceled_reason: "El cliente no aceptó el presupuesto", parts_cost: "2000.00" });
      await expect(as(tech, async (c) => c.query("select public.add_repair_part($1, $2, 1)", [order, productA]))).rejects.toThrow(/repair_locked/);
    });

    it("las compras ingresan stock con costo promedio ponderado y generan el egreso", async () => {
      const prod = (await one<{ id: string }>(admin, "insert into public.products (tenant_id, name, purchase_price, stock) values ($1, 'Pantalla X', 100, 10) returning id", [tenantA])).id;
      const purchase = (
        await one<{ id: string }>(admin, "select public.register_purchase($1, null, $2, current_date, 'FC-0001', null, $3) id", [
          tenantA,
          JSON.stringify([{ product_id: prod, quantity: 10, unit_cost: 200 }]),
          await method(tenantA, "transfer"),
        ])
      ).id;
      const p = await db.query("select stock, avg_cost, purchase_price from public.products where id = $1", [prod]);
      expect(p.rows[0]).toEqual({ stock: "20.00", avg_cost: "150.00", purchase_price: "200.00" });
      const e = await db.query("select amount, category from public.expenses where purchase_id = $1", [purchase]);
      expect(e.rows[0]).toEqual({ amount: "2000.00", category: "parts_purchase" });
      // Ajuste con motivo obligatorio
      await expect(as(admin, async (c) => c.query("select public.adjust_stock($1, -1, '')", [prod]))).rejects.toThrow(/reason_required/);
      await as(admin, async (c) => c.query("select public.adjust_stock($1, -1, 'Pantalla rota en el depósito')", [prod]));
      expect((await db.query("select stock from public.products where id = $1", [prod])).rows[0].stock).toBe("19.00");
    });
  });

  // ── Pagos y finanzas ─────────────────────────────────────────────────────
  describe("pagos y finanzas", () => {
    let fin: string; // negocio aislado para cálculos exactos
    let finOwner: string;

    beforeAll(async () => {
      finOwner = await createUser("finanzas@c.test");
      fin = (await one<{ id: string }>(finOwner, "select public.create_tenant('Servicio C', 'servicio-c') id")).id;
    });

    it("pagos parciales: no superan el saldo, son idempotentes y no duplican la facturación", async () => {
      const cust = await newCustomer(finOwner, fin, "Carlos Díaz");
      const prod = (await one<{ id: string }>(finOwner, "insert into public.products (tenant_id, name, purchase_price, sale_price, stock) values ($1, 'Módulo', 8000, 15000, 3) returning id", [fin])).id;
      const order = await newOrder(finOwner, fin, cust);
      await as(finOwner, async (c) => c.query("select public.add_repair_part($1, $2, 1)", [order, prod]));
      await setPrices(finOwner, order, 30000, 30000);
      const cash = await method(fin, "cash");

      await as(finOwner, async (c) => c.query("select public.register_payment($1, 10000, $2, null, 'seña', 'k-1')", [order, cash]));
      await as(finOwner, async (c) => c.query("select public.register_payment($1, 10000, $2, null, 'seña', 'k-1')", [order, cash])); // reintento
      await as(finOwner, async (c) => c.query("select public.register_payment($1, 15000, $2)", [order, await method(fin, "transfer")]));
      await expect(as(finOwner, async (c) => c.query("select public.register_payment($1, 6000, $2)", [order, cash]))).rejects.toThrow(/payment_exceeds_balance/);
      await as(finOwner, async (c) => c.query("select public.register_payment($1, 5000, $2)", [order, cash]));
      const o = await db.query("select amount_paid from public.repair_orders where id = $1", [order]);
      expect(o.rows[0].amount_paid).toBe("30000.00");
      const n = await db.query("select count(*)::int n from public.payments where repair_order_id = $1", [order]);
      expect(n.rows[0].n).toBe(3);

      await moveTo(finOwner, order, "repairing", "ready", "delivered");

      // Egresos: operativo (resta) y personal (no resta)
      await as(finOwner, async (c) => c.query("insert into public.expenses (tenant_id, category, description, amount, method_id) values ($1, 'rent', 'Alquiler', 4000, $2)", [fin, cash]));
      await as(finOwner, async (c) => c.query("insert into public.expenses (tenant_id, category, scope, description, amount, method_id) values ($1, 'withdrawal', 'personal', 'Retiro personal', 1000, $2)", [fin, cash]));

      const s = (await one<{ s: Record<string, number> }>(finOwner, "select public.finance_summary($1, now() - interval '1 day', now() + interval '1 day') s", [fin])).s;
      expect(Number(s.revenue)).toBe(30000); // una sola vez, aunque hubo 3 pagos
      expect(Number(s.collected)).toBe(30000);
      expect(Number(s.materials_cost)).toBe(8000);
      expect(Number(s.operating_expenses)).toBe(4000);
      expect(Number(s.personal_expenses)).toBe(1000);
      expect(Number(s.estimated_profit)).toBe(18000); // 30000 − 8000 − 4000
      expect(Number(s.receivable)).toBe(0);
    });

    it("anular un pago recalcula el saldo y exige motivo", async () => {
      const cust = await newCustomer(finOwner, fin, "Ana Gómez");
      const order = await newOrder(finOwner, fin, cust);
      await setPrices(finOwner, order, 10000, null);
      const pay = (await one<{ id: string }>(finOwner, "select public.register_payment($1, 4000, $2) id", [order, await method(fin, "transfer")])).id;
      await expect(as(finOwner, async (c) => c.query("select public.void_payment($1, '')", [pay]))).rejects.toThrow(/reason_required/);
      await as(finOwner, async (c) => c.query("select public.void_payment($1, 'Transferencia rechazada')", [pay]));
      expect((await db.query("select amount_paid from public.repair_orders where id = $1", [order])).rows[0].amount_paid).toBe("0.00");
      await expect(as(finOwner, async (c) => c.query("select public.void_payment($1, 'otra vez')", [pay]))).rejects.toThrow(/record_voided/);
    });

    it("la caja calcula el efectivo esperado y la diferencia al cerrar", async () => {
      const cash = await method(fin, "cash");
      const reg = (await one<{ id: string }>(finOwner, "select public.open_cash_register($1, 5000) id", [fin])).id;
      await expect(as(finOwner, async (c) => c.query("select public.open_cash_register($1, 0)", [fin]))).rejects.toThrow(/cash_register_already_open/);
      const cust = await newCustomer(finOwner, fin, "Pedro Ruiz");
      const order = await newOrder(finOwner, fin, cust);
      await as(finOwner, async (c) => c.query("select public.register_payment($1, 3000, $2)", [order, cash])); // sin precio aún: seña
      await as(finOwner, async (c) => c.query("select public.register_payment($1, 2000, $2)", [order, await method(fin, "transfer")])); // no es efectivo
      await as(finOwner, async (c) => c.query("insert into public.expenses (tenant_id, category, description, amount, method_id) values ($1, 'other', 'Insumos de limpieza', 500, $2)", [fin, cash]));
      await as(finOwner, async (c) => c.query("select public.close_cash_register($1, 7400, 'Faltan 100')", [reg]));
      const r = await db.query("select expected_amount, counted_amount, difference from public.cash_registers where id = $1", [reg]);
      expect(r.rows[0]).toEqual({ expected_amount: "7500.00", counted_amount: "7400.00", difference: "-100.00" });
    });

    it("ventas de mostrador: descuentan stock, registran el pago y se anulan devolviendo stock", async () => {
      const prod = (await one<{ id: string }>(finOwner, "insert into public.products (tenant_id, name, purchase_price, sale_price, stock) values ($1, 'Funda', 1000, 3000, 10) returning id", [fin])).id;
      const sale = (
        await one<{ id: string }>(finOwner, "select public.create_sale($1, null, $2, $3, null, 'sale-1') id", [
          fin,
          JSON.stringify([{ product_id: prod, quantity: 2, unit_price: 3000 }, { description: "Templado colocado", quantity: 1, unit_price: 2000 }]),
          await method(fin, "mercadopago"),
        ])
      ).id;
      const again = (await one<{ id: string }>(finOwner, "select public.create_sale($1, null, $2, $3, null, 'sale-1') id", [fin, JSON.stringify([{ product_id: prod, quantity: 2, unit_price: 3000 }]), await method(fin, "mercadopago")])).id;
      expect(again).toBe(sale);
      const s = await db.query("select number, total, cost_total from public.sales where id = $1", [sale]);
      expect(s.rows[0]).toEqual({ number: "V-000001", total: "8000.00", cost_total: "2000.00" });
      expect((await db.query("select stock from public.products where id = $1", [prod])).rows[0].stock).toBe("8.00");
      await as(finOwner, async (c) => c.query("select public.void_sale($1, 'Devolución del cliente')", [sale]));
      expect((await db.query("select stock from public.products where id = $1", [prod])).rows[0].stock).toBe("10.00");
      const pay = await db.query("select voided_at is not null voided from public.payments where sale_id = $1", [sale]);
      expect(pay.rows[0].voided).toBe(true);
    });
  });

  // ── Suscripción ──────────────────────────────────────────────────────────
  describe("suscripción", () => {
    it("con la prueba vencida el negocio queda en solo lectura (puede consultar, no operar)", async () => {
      const u = await createUser("vencido@d.test");
      const t = (await one<{ id: string }>(u, "select public.create_tenant('Servicio D', 'servicio-d') id")).id;
      const cust = await newCustomer(u, t, "Cliente D");
      await db.query("update public.subscriptions set access_until = now() - interval '1 minute', status = 'expired' where tenant_id = $1", [t]);
      expect((await one<{ a: string }>(u, "select public.tenant_access($1) a", [t])).a).toBe("read_only");
      const read = await as(u, async (c) => c.query("select count(*)::int n from public.customers where tenant_id = $1", [t]));
      expect(read.rows[0].n).toBe(1);
      await expect(newOrder(u, t, cust)).rejects.toThrow(/subscription_inactive/);
      await expect(as(u, async (c) => c.query("insert into public.customers (tenant_id, full_name) values ($1, 'Nuevo')", [t]))).rejects.toThrow(/row-level security/);
    });

    it("respeta el límite de usuarios del plan en las invitaciones", async () => {
      // tenantA ya tiene 5 miembros activos y el plan de prueba (Pro) admite 5
      await expect(
        as(owner, async (c) => c.query("select public.create_invitation($1, 'nuevo@a.test', (select id from public.roles where key = 'technician'))", [tenantA])),
      ).rejects.toThrow(/plan_limit_users/);
    });
  });

  // ── Invitaciones y CRM ───────────────────────────────────────────────────
  describe("invitaciones y CRM", () => {
    it("la invitación se acepta solo con el token y el correo correctos", async () => {
      const u = await createUser("dueno@e.test");
      const t = (await one<{ id: string }>(u, "select public.create_tenant('Servicio E', 'servicio-e') id")).id;
      const invited = await createUser("tecnico@e.test");
      const stranger = await createUser("extrano@e.test");
      const token = (await one<{ t: string }>(u, "select public.create_invitation($1, 'TECNICO@e.test', (select id from public.roles where key = 'technician')) t", [t])).t;
      expect(token).toMatch(/^[0-9a-f]{64}$/);
      // El token no se guarda en claro
      expect((await db.query("select count(*)::int n from public.invitations where token_hash = $1", [token])).rows[0].n).toBe(0);
      await expect(as(stranger, async (c) => c.query("select public.accept_invitation($1)", [token]))).rejects.toThrow(/invitation_email_mismatch/);
      await expect(as(invited, async (c) => c.query("select public.accept_invitation('nope')"))).rejects.toThrow(/invitation_invalid/);
      expect((await one<{ id: string }>(invited, "select public.accept_invitation($1) id", [token])).id).toBe(t);
      await expect(as(invited, async (c) => c.query("select public.accept_invitation($1)", [token]))).rejects.toThrow(/invitation_invalid/);
      const r = await as(invited, async (c) => c.query("select count(*)::int n from public.tenants where id = $1", [t]));
      expect(r.rows[0].n).toBe(1);
      // Un administrador no puede invitar propietarios
      const adm = await createUser("admin@e.test");
      await addMember(t, adm, "admin");
      await expect(as(adm, async (c) => c.query("select public.create_invitation($1, 'x@e.test', (select id from public.roles where key = 'owner'))", [t]))).rejects.toThrow(/forbidden_rank/);
    });

    it("detecta posibles clientes duplicados por teléfono o nombre parecido", async () => {
      const byPhone = await as(recep, async (c) => c.query("select id, reason from public.find_customer_duplicates($1, 'Otra Persona', '0351 15 555-1234')", [tenantA]));
      expect(byPhone.rows[0]).toMatchObject({ id: customerA, reason: "phone" });
      const byName = await as(recep, async (c) => c.query("select id, reason from public.find_customer_duplicates($1, 'juana perez', null)", [tenantA]));
      expect(byName.rows[0]).toMatchObject({ id: customerA, reason: "name" });
      const otherTenant = await as(outsider, async (c) => c.query("select count(*)::int n from public.find_customer_duplicates($1, 'Juana Pérez', '3515551234')", [tenantA]));
      expect(otherTenant.rows[0].n).toBe(0);
    });

    it("no se puede borrar un cliente con historial (se archiva)", async () => {
      await expect(as(owner, async (c) => c.query("delete from public.customers where id = $1", [customerA]))).rejects.toThrow(/foreign key/);
    });

    it("registra el consentimiento comercial con fecha", async () => {
      await as(recep, async (c) => c.query("update public.customers set marketing_consent = true where id = $1", [customerA]));
      const r = await db.query("select marketing_consent_at from public.customers where id = $1", [customerA]);
      expect(r.rows[0].marketing_consent_at).not.toBeNull();
    });
  });

  // ── Fase 2: búsquedas, firma y panel ─────────────────────────────────────
  describe("fase 2", () => {
    it("busca clientes por nombre sin acentos y por teléfono en otro formato, solo en el propio negocio", async () => {
      const byName = await as(tech, async (c) => c.query("select id, total_count from public.search_customers($1, 'JUANA PEREZ')", [tenantA]));
      expect(byName.rows.map((r) => r.id)).toContain(customerA);
      const byPhone = await as(tech, async (c) => c.query("select id from public.search_customers($1, '0351 15 555-1234')", [tenantA]));
      expect(byPhone.rows.map((r) => r.id)).toContain(customerA);
      const cross = await as(outsider, async (c) => c.query("select count(*)::int n from public.search_customers($1, 'Juana')", [tenantA]));
      expect(cross.rows[0].n).toBe(0);
    });

    it("busca órdenes por número, equipo e IMEI y filtra abiertas", async () => {
      const order = await newOrder(recep, tenantA, customerA);
      const num = (await db.query("select order_number from public.repair_orders where id = $1", [order])).rows[0].order_number as string;
      for (const q of [num.toLowerCase(), "samsung a52", "1234567890"]) {
        const r = await as(tech, async (c) => c.query("select id from public.search_repair_orders($1, $2, 'open')", [tenantA, q]));
        expect(r.rows.map((x) => x.id), q).toContain(order);
      }
      const cross = await as(outsider, async (c) => c.query("select count(*)::int n from public.search_repair_orders($1, null)", [tenantA]));
      expect(cross.rows[0].n).toBe(0);
    });

    it("la firma solo acepta rutas de la propia orden y marca la aceptación", async () => {
      const order = await newOrder(recep, tenantA, customerA);
      const bad = `${tenantB}/repairs/${order}/signature-x.png`;
      await expect(as(recep, async (c) => c.query("select public.set_repair_signature($1, $2)", [order, bad]))).rejects.toThrow(/invalid_reference/);
      const ok = `${tenantA}/repairs/${order}/signature-1.png`;
      await as(recep, async (c) => c.query("select public.set_repair_signature($1, $2)", [order, ok]));
      const r = await db.query("select intake_signature_path, intake_signed_at, customer_accepted_at from public.repair_orders where id = $1", [order]);
      expect(r.rows[0].intake_signature_path).toBe(ok);
      expect(r.rows[0].customer_accepted_at).not.toBeNull();
      await expect(as(outsider, async (c) => c.query("select public.set_repair_signature($1, $2)", [order, ok]))).rejects.toThrow(/forbidden/);
      // Columna no editable directamente
      await expect(as(recep, async (c) => c.query("update public.repair_orders set intake_signature_path = 'x' where id = $1", [order]))).rejects.toThrow(/permission denied/);
    });

    it("las fotos solo pueden apuntar a la carpeta de su orden", async () => {
      const order = await newOrder(recep, tenantA, customerA);
      await expect(
        as(tech, async (c) => c.query("insert into public.repair_photos (tenant_id, repair_order_id, storage_path) values ($1, $2, $3)", [tenantA, order, `${tenantB}/repairs/${order}/a.jpg`])),
      ).rejects.toThrow(/repair_photos_path_scope/);
      await as(tech, async (c) => c.query("insert into public.repair_photos (tenant_id, repair_order_id, storage_path) values ($1, $2, $3)", [tenantA, order, `${tenantA}/repairs/${order}/a.jpg`]));
    });

    it("el panel oculta el dinero a quien no tiene finanzas y rechaza otro negocio", async () => {
      const techView = await one<{ s: Record<string, unknown> }>(tech, "select public.dashboard_summary($1) s", [tenantA]);
      expect(Number(techView.s.open)).toBeGreaterThan(0);
      expect(techView.s.finance).toBeNull();
      const ownerView = await one<{ s: { finance: Record<string, unknown> } }>(owner, "select public.dashboard_summary($1) s", [tenantA]);
      expect(ownerView.s.finance).toHaveProperty("collected_today");
      expect(ownerView.s.finance).toHaveProperty("estimated_profit");
      await expect(as(outsider, async (c) => c.query("select public.dashboard_summary($1)", [tenantA]))).rejects.toThrow(/forbidden/);
    });

    it("filtra órdenes atrasadas: fecha prometida vencida y todavía sin terminar", async () => {
      const late = await newOrder(recep, tenantA, customerA, { estimated_delivery_at: new Date(Date.now() - 86_400_000).toISOString() });
      const onTime = await newOrder(recep, tenantA, customerA, { estimated_delivery_at: new Date(Date.now() + 86_400_000).toISOString() });
      const ids = (await as(tech, async (c) => c.query("select id from public.search_repair_orders($1, null, 'overdue', null, 100)", [tenantA]))).rows.map((r) => r.id);
      expect(ids).toContain(late);
      expect(ids).not.toContain(onTime);
    });

    it("las transiciones de estado de la interfaz coinciden con las de la base", async () => {
      const { rows } = await db.query(
        "select f, t, public.repair_transition_allowed(f, t) ok from unnest($1::text[]) f cross join unnest($1::text[]) t",
        [REPAIR_STATUSES],
      );
      expect(rows).toHaveLength(REPAIR_STATUSES.length ** 2);
      for (const r of rows) expect(transitionAllowed(r.f, r.t), `${r.f} → ${r.t}`).toBe(r.ok);
    });

    it("solo hay una política de garantía por defecto y solo la cambia quien administra", async () => {
      const id = (await one<{ id: string }>(owner, "insert into public.warranty_policies (tenant_id, name, days) values ($1, 'Garantía extendida', 90) returning id", [tenantA])).id;
      await expect(as(tech, async (c) => c.query("select public.set_default_warranty_policy($1)", [id]))).rejects.toThrow(/forbidden/);
      await expect(as(outsider, async (c) => c.query("select public.set_default_warranty_policy($1)", [id]))).rejects.toThrow(/forbidden/);
      await as(owner, async (c) => c.query("select public.set_default_warranty_policy($1)", [id]));
      const r = await db.query("select id from public.warranty_policies where tenant_id = $1 and is_default", [tenantA]);
      expect(r.rows.map((x) => x.id)).toEqual([id]);
      // La próxima orden toma la nueva política
      const order = await newOrder(recep, tenantA, customerA);
      expect((await db.query("select warranty_days from public.repair_orders where id = $1", [order])).rows[0].warranty_days).toBe(90);
    });

    it("marca stock bajo de forma derivada (no editable)", async () => {
      const id = (await one<{ id: string }>(owner, "insert into public.products (tenant_id, name, min_stock) values ($1, 'Flex de prueba', 2) returning id", [tenantA])).id;
      expect((await db.query("select low_stock from public.products where id = $1", [id])).rows[0].low_stock).toBe(true);
      await as(owner, async (c) => c.query("select public.adjust_stock($1, 5, 'Compra inicial', 100)", [id]));
      expect((await db.query("select low_stock from public.products where id = $1", [id])).rows[0].low_stock).toBe(false);
      await expect(as(owner, async (c) => c.query("update public.products set low_stock = true where id = $1", [id]))).rejects.toThrow();
    });

    it("los datos de demostración se cargan con las reglas reales y quedan marcados como demo", async () => {
      const email = "demo-owner@nexus.test";
      await createUser(email);
      const sql = readFileSync(path.join(root, "supabase/seed-demo.sql"), "utf8").replace("reemplazar@ejemplo.com", email);
      await db.query(sql);
      await db.query("select set_config('request.jwt.claims', '', false)");
      const t = (await db.query("select t.id, t.is_demo from public.tenants t join auth.users u on u.id = t.created_by where u.email = $1", [email])).rows;
      expect(t).toHaveLength(1);
      expect(t[0].is_demo).toBe(true);
      const counts = (
        await db.query(
          `select (select count(*) from public.repair_orders where tenant_id = $1)::int orders,
                  (select count(*) from public.warranties where tenant_id = $1)::int warranties,
                  (select count(*) from public.stock_movements where tenant_id = $1)::int movements`,
          [t[0].id],
        )
      ).rows[0];
      expect(counts).toEqual({ orders: 6, warranties: 1, movements: expect.any(Number) });
      const fin = (
        await db.query(
          `select (select count(*) from public.sales where tenant_id = $1)::int sales,
                  (select count(*) from public.purchases where tenant_id = $1)::int purchases,
                  (select count(*) from public.expenses where tenant_id = $1)::int expenses,
                  (select count(*) from public.cash_registers where tenant_id = $1 and closed_at is null)::int open_cash`,
          [t[0].id],
        )
      ).rows[0];
      expect(fin).toEqual({ sales: 1, purchases: 1, expenses: 4, open_cash: 1 });
      expect(counts.movements).toBeGreaterThan(5);
    });
  });

  describe("fase 3: finanzas", () => {
    let t3: string;
    let o3: string; // dueño
    let r3: string; // recepcionista
    let a3: string; // contador
    let cash3: string;
    let transfer3: string;

    beforeAll(async () => {
      o3 = await createUser("f3-owner@c.test");
      r3 = await createUser("f3-recep@c.test");
      a3 = await createUser("f3-contador@c.test");
      t3 = (await one<{ id: string }>(o3, "select public.create_tenant('Servicio F3', 'servicio-f3') id")).id;
      await addMember(t3, r3, "receptionist");
      await addMember(t3, a3, "accountant");
      cash3 = await method(t3, "cash");
      transfer3 = await method(t3, "transfer");
    });

    it("los egresos se anulan solo por función, con motivo y nunca en una caja cerrada", async () => {
      const reg = (await one<{ id: string }>(o3, "select public.open_cash_register($1, 1000) id", [t3])).id;
      const e1 = (await one<{ id: string }>(a3, "insert into public.expenses (tenant_id, category, description, amount, method_id) values ($1, 'other', 'Café', 300, $2) returning id", [t3, cash3])).id;
      const e2 = (await one<{ id: string }>(a3, "insert into public.expenses (tenant_id, category, description, amount, method_id) values ($1, 'other', 'Cinta', 200, $2) returning id", [t3, cash3])).id;
      // Ya no se puede actualizar la tabla directamente
      await expect(as(a3, async (c) => c.query("update public.expenses set voided_at = now(), void_reason = 'xxx' where id = $1", [e1]))).rejects.toThrow(/permission denied/);
      await expect(as(a3, async (c) => c.query("select public.void_expense($1, '')", [e1]))).rejects.toThrow(/reason_required/);
      await expect(as(r3, async (c) => c.query("select public.void_expense($1, 'error de carga')", [e1]))).rejects.toThrow(/forbidden/);
      await expect(as(outsider, async (c) => c.query("select public.void_expense($1, 'error de carga')", [e1]))).rejects.toThrow(/forbidden/);
      await as(a3, async (c) => c.query("select public.void_expense($1, 'Cargado dos veces')", [e1]));
      expect((await one<{ v: string }>(a3, "select public.cash_register_expected($1) v", [reg])).v).toBe("800.00");
      // Fecha futura rechazada
      await expect(
        as(a3, async (c) => c.query("insert into public.expenses (tenant_id, category, description, amount, method_id, spent_at) values ($1, 'rent', 'Alquiler', 1, $2, now() + interval '10 days')", [t3, transfer3])),
      ).rejects.toThrow(/invalid_date/);
      await as(r3, async (c) => c.query("select public.close_cash_register($1, 800)", [reg]));
      await expect(as(a3, async (c) => c.query("select public.void_expense($1, 'tarde')", [e2]))).rejects.toThrow(/cash_register_closed/);
    });

    it("la recepcionista ve los movimientos de su caja (cobros y egresos) y otro negocio no", async () => {
      const reg = (await one<{ id: string }>(r3, "select public.open_cash_register($1, 0) id", [t3])).id;
      const cust = await newCustomer(o3, t3, "Cliente Caja");
      const order = await newOrder(o3, t3, cust);
      await as(r3, async (c) => c.query("select public.register_payment($1, 1500, $2)", [order, cash3]));
      await as(a3, async (c) => c.query("insert into public.expenses (tenant_id, category, description, amount, method_id) values ($1, 'transport', 'Cadete', 400, $2)", [t3, cash3]));
      const rows = (await as(r3, async (c) => c.query("select kind, amount, order_number from public.cash_register_movements($1)", [reg]))).rows;
      expect(rows.map((r) => [r.kind, r.amount]).sort()).toEqual([["expense", "400.00"], ["income", "1500.00"]]);
      expect(rows.find((r) => r.kind === "income")?.order_number).toMatch(/-\d{6}$/);
      await expect(as(outsider, async (c) => c.query("select * from public.cash_register_movements($1)", [reg]))).rejects.toThrow(/forbidden/);
      await expect(as(tech, async (c) => c.query("select * from public.cash_register_movements($1)", [reg]))).rejects.toThrow(/forbidden/);
      await as(r3, async (c) => c.query("select public.close_cash_register($1, 1100)", [reg]));
    });

    it("una venta en efectivo de una caja cerrada no se anula", async () => {
      const reg = (await one<{ id: string }>(r3, "select public.open_cash_register($1, 0) id", [t3])).id;
      const sale = (await one<{ id: string }>(r3, "select public.create_sale($1, null, $2, $3) id", [t3, JSON.stringify([{ description: "Carga de chip", quantity: 1, unit_price: 500 }]), cash3])).id;
      await as(r3, async (c) => c.query("select public.close_cash_register($1, 500)", [reg]));
      await expect(as(o3, async (c) => c.query("select public.void_sale($1, 'devolución')", [sale]))).rejects.toThrow(/cash_register_closed/);
    });

    it("anular una compra devuelve stock, revierte el costo promedio y anula el egreso", async () => {
      const prod = (await one<{ id: string }>(o3, "insert into public.products (tenant_id, name) values ($1, 'Batería F3') returning id", [t3])).id;
      await as(o3, async (c) => c.query("select public.register_purchase($1, null, $2)", [t3, JSON.stringify([{ product_id: prod, quantity: 10, unit_cost: 100 }])]));
      const pu = (
        await one<{ id: string }>(o3, "select public.register_purchase($1, null, $2, current_date, null, null, $3) id", [t3, JSON.stringify([{ product_id: prod, quantity: 10, unit_cost: 300 }]), transfer3])
      ).id;
      expect((await db.query("select stock, avg_cost from public.products where id = $1", [prod])).rows[0]).toEqual({ stock: "20.00", avg_cost: "200.00" });
      await expect(as(a3, async (c) => c.query("select public.void_expense(id, 'no') from public.expenses where purchase_id = $1", [pu]))).rejects.toThrow(/void_purchase_instead/);
      await expect(as(r3, async (c) => c.query("select public.void_purchase($1, 'error')", [pu]))).rejects.toThrow(/forbidden/);
      await as(o3, async (c) => c.query("select public.void_purchase($1, 'Factura duplicada')", [pu]));
      expect((await db.query("select stock, avg_cost from public.products where id = $1", [prod])).rows[0]).toEqual({ stock: "10.00", avg_cost: "100.00" });
      expect((await db.query("select voided_at is not null v from public.expenses where purchase_id = $1", [pu])).rows[0].v).toBe(true);
      expect((await db.query("select status from public.purchases where id = $1", [pu])).rows[0].status).toBe("voided");
      await expect(as(o3, async (c) => c.query("select public.void_purchase($1, 'otra vez')", [pu]))).rejects.toThrow(/record_voided/);
      // Si el stock ya se usó, no se puede anular
      const pu2 = (await one<{ id: string }>(o3, "select public.register_purchase($1, null, $2) id", [t3, JSON.stringify([{ product_id: prod, quantity: 5, unit_cost: 100 }])])).id;
      await as(o3, async (c) => c.query("select public.adjust_stock($1, -12, 'Rotura')", [prod]));
      await expect(as(o3, async (c) => c.query("select public.void_purchase($1, 'error')", [pu2]))).rejects.toThrow(/insufficient_stock/);
    });

    it("los reportes cuadran con el resumen y se ocultan a quien no tiene finanzas", async () => {
      const from = "now() - interval '2 days'";
      const to = "now() + interval '1 day'";
      const sum = (await one<{ s: Record<string, string> }>(a3, `select public.finance_summary($1, ${from}, ${to}) s`, [t3])).s;
      const series = (await as(a3, async (c) => c.query(`select * from public.finance_series($1, ${from}, ${to}, 'day')`, [t3]))).rows;
      expect(series.length).toBeGreaterThanOrEqual(3);
      const total = (k: string) => series.reduce((acc, r) => acc + Number(r[k]), 0);
      expect(total("revenue")).toBe(Number(sum.revenue));
      expect(total("collected")).toBe(Number(sum.collected));
      expect(total("expenses")).toBe(Number(sum.operating_expenses));
      expect(total("profit")).toBe(Number(sum.estimated_profit));

      const b = (await one<{ b: Record<string, { amount?: string }[]> }>(a3, `select public.finance_breakdown($1, ${from}, ${to}) b`, [t3])).b;
      const byMethod = b.collected_by_method.reduce((acc, r) => acc + Number(r.amount), 0);
      expect(byMethod).toBe(Number(sum.collected));
      expect(b.expenses_by_category.length).toBeGreaterThan(0);

      for (const fn of [`finance_series($1, ${from}, ${to})`, `finance_breakdown($1, ${from}, ${to})`]) {
        await expect(as(r3, async (c) => c.query(`select * from public.${fn}`, [t3]))).rejects.toThrow(/forbidden/);
        await expect(as(outsider, async (c) => c.query(`select * from public.${fn}`, [t3]))).rejects.toThrow(/forbidden/);
      }
      await expect(as(a3, async (c) => c.query("select * from public.finance_series($1, now(), now() - interval '1 day')", [t3]))).rejects.toThrow(/invalid_range/);
    });

    it("rentabilidad por servicio y serie mensual con meses vacíos", async () => {
      const cust = await newCustomer(o3, t3, "Cliente Servicio");
      const prod = (await one<{ id: string }>(o3, "insert into public.products (tenant_id, name) values ($1, 'Pin F3') returning id", [t3])).id;
      await as(o3, async (c) => c.query("select public.adjust_stock($1, 5, 'Inicial', 1000)", [prod]));
      const order = await newOrder(o3, t3, cust, { service_type: "Cambio de pin" });
      await as(o3, async (c) => c.query("select public.add_repair_part($1, $2, 1)", [order, prod]));
      await setPrices(o3, order, 9000, 9000);
      await as(o3, async (c) => c.query("select public.register_payment($1, 9000, $2)", [order, transfer3]));
      await moveTo(o3, order, "repairing", "ready", "delivered");
      const b = (await one<{ b: { by_service: { service_type: string; revenue: string; profit: string }[]; top_products: { name: string }[] } }>(
        a3,
        "select public.finance_breakdown($1, now() - interval '1 hour', now() + interval '1 hour') b",
        [t3],
      )).b;
      const svc = b.by_service.find((x) => x.service_type === "Cambio de pin");
      expect(svc && [Number(svc.revenue), Number(svc.profit)]).toEqual([9000, 8000]);
      expect(b.top_products.map((p) => p.name)).toContain("Pin F3");
      const months = (await as(a3, async (c) => c.query("select bucket from public.finance_series($1, now() - interval '70 days', now(), 'month')", [t3]))).rows;
      expect(months.length).toBeGreaterThanOrEqual(3);
    });

    it("los totales de cobros por medio respetan quién puede ver pagos", async () => {
      const from = "now() - interval '2 days'";
      const to = "now() + interval '1 day'";
      const recep = (await as(r3, async (c) => c.query(`select sum(amount)::numeric total from public.payments_totals($1, ${from}, ${to})`, [t3]))).rows[0].total;
      const owner = (await one<{ s: { collected: string } }>(o3, `select public.finance_summary($1, ${from}, ${to}) s`, [t3])).s.collected;
      expect(Number(recep)).toBe(Number(owner));
      const techRows = (await as(tech, async (c) => c.query(`select * from public.payments_totals($1, ${from}, ${to})`, [t3]))).rows;
      expect(techRows).toHaveLength(0);
      const outsiderRows = (await as(outsider, async (c) => c.query(`select * from public.payments_totals($1, ${from}, ${to})`, [t3]))).rows;
      expect(outsiderRows).toHaveLength(0);
    });
  });
  describe("fase 4: automatizaciones, portal y notificaciones", () => {
    let t4: string;
    let o4: string; // dueño
    let r4: string; // recepcionista
    let k4: string; // técnico
    let a4: string; // contador
    let cust4: string;

    const svc = <T>(fn: (c: Client) => Promise<T>) => as(null, fn, "service_role");
    const jobsFor = async (order: string) =>
      (await db.query("select id, status, event, rule_id, attempts, run_at, last_error from public.automation_jobs where repair_order_id = $1 order by created_at", [order])).rows;
    const connect = (tenant: string) =>
      db.query(
        "insert into public.whatsapp_accounts (tenant_id, phone_number_id, access_token_ciphertext, status) values ($1, '1234567890', 'v1.cifrado-de-prueba-xxxxxxxx', 'connected') on conflict (tenant_id) do update set status = 'connected'",
        [tenant],
      );

    beforeAll(async () => {
      o4 = await createUser("f4-owner@d.test");
      r4 = await createUser("f4-recep@d.test");
      k4 = await createUser("f4-tecnico@d.test");
      a4 = await createUser("f4-contador@d.test");
      t4 = (await one<{ id: string }>(o4, "select public.create_tenant('Servicio F4', 'servicio-f4') id")).id;
      await addMember(t4, r4, "receptionist");
      await addMember(t4, k4, "technician");
      await addMember(t4, a4, "accountant");
      cust4 = await newCustomer(r4, t4, "Lucía Gómez", "0351 15 555-7777");
    });

    it("el alta del negocio crea plantillas y reglas por defecto", async () => {
      const t = (await as(o4, async (c) => c.query("select key from public.message_templates where tenant_id = $1", [t4]))).rows;
      expect(t).toHaveLength(6);
      const r = (await as(o4, async (c) => c.query("select key, enabled from public.automation_rules where tenant_id = $1 order by key", [t4]))).rows;
      expect(r).toHaveLength(6);
      expect(r.filter((x) => x.enabled).map((x) => x.key).sort()).toEqual(["on_ready", "on_received"]);
      // El número para WhatsApp coincide con TypeScript
      expect((await db.query("select public.whatsapp_number('0351 15 555-7777') n")).rows[0].n).toBe(toWhatsAppNumber("0351 15 555-7777"));
      // Las variables de plantilla coinciden con TypeScript
      expect((await db.query("select public.template_variables() v")).rows[0].v).toEqual(Object.keys(TEMPLATE_VARIABLES));
    });

    it("sin WhatsApp conectado no se encola nada", async () => {
      const order = await newOrder(r4, t4, cust4);
      expect(await jobsFor(order)).toHaveLength(0);
    });

    it("los cambios de estado encolan una vez por regla y respetan al cliente que no quiere mensajes", async () => {
      await connect(t4);
      const order = await newOrder(r4, t4, cust4);
      await setPrices(o4, order, 20000, 20000);
      await moveTo(k4, order, "diagnosing", "repairing", "ready");
      const jobs = await jobsFor(order);
      expect(jobs.map((j) => j.status)).toEqual(["pending", "pending"]); // recibida + lista
      // Cliente sin contacto
      const quiet = await newCustomer(r4, t4, "No Molestar", "351 555-0001");
      await as(r4, async (c) => c.query("update public.customers set contact_preference = 'none' where id = $1", [quiet]));
      const order2 = await newOrder(r4, t4, quiet);
      expect(await jobsFor(order2)).toHaveLength(0);
      // Sin teléfono válido tampoco
      const nophone = await newCustomer(r4, t4, "Sin Teléfono");
      expect(await jobsFor(await newOrder(r4, t4, nophone))).toHaveLength(0);
    });

    it("la cola: toma sin duplicar, reintenta con espera creciente y avisa al agotar intentos", async () => {
      await db.query("update public.automation_jobs set status = 'canceled' where tenant_id = $1 and status = 'pending'", [t4]);
      const order = await newOrder(r4, t4, cust4);
      const [job] = await jobsFor(order);
      // Usuarios no pueden operar la cola
      await expect(as(o4, async (c) => c.query("select * from public.claim_automation_jobs(10)"))).rejects.toThrow(/permission denied/);
      const first = (await svc(async (c) => c.query("select id, attempts from public.claim_automation_jobs(10)"))).rows;
      expect(first.map((j) => j.id)).toContain(job.id);
      expect(first.find((j) => j.id === job.id)!.attempts).toBe(1);
      // Un segundo worker no la vuelve a tomar mientras está bloqueada
      const second = (await svc(async (c) => c.query("select id from public.claim_automation_jobs(10)"))).rows;
      expect(second.map((j) => j.id)).not.toContain(job.id);
      const ctx = (await svc(async (c) => c.query("select public.automation_job_context($1) x", [job.id]))).rows[0].x;
      expect(ctx.to).toBe("5493515557777");
      expect(ctx.order.device).toBe("Samsung A52");
      expect(JSON.stringify(ctx)).not.toContain("35123456789012");

      expect((await svc(async (c) => c.query("select public.complete_automation_job($1, 'retry', 'timeout') s", [job.id]))).rows[0].s).toBe("pending");
      let row = (await jobsFor(order))[0];
      const wait = (new Date(row.run_at).getTime() - Date.now()) / 60000;
      expect(wait).toBeGreaterThan(0.5);
      expect(wait).toBeLessThan(1.5);
      // Agota los 5 intentos
      for (let i = 2; i <= 5; i++) {
        await db.query("update public.automation_jobs set run_at = now() - interval '1 second' where id = $1", [job.id]);
        await svc(async (c) => c.query("select * from public.claim_automation_jobs(10, $1)", [[job.id]]));
        await svc(async (c) => c.query("select public.complete_automation_job($1, 'retry', 'error 500')", [job.id]));
      }
      row = (await jobsFor(order))[0];
      expect([row.status, row.attempts]).toEqual(["failed", 5]);
      const notes = (await as(o4, async (c) => c.query("select kind from public.notifications where tenant_id = $1 and kind = 'message_failed'", [t4]))).rows;
      expect(notes.length).toBeGreaterThan(0);
      // El recepcionista no gestiona automatizaciones: no recibe ese aviso
      expect((await as(r4, async (c) => c.query("select 1 from public.notifications where kind = 'message_failed'"))).rows).toHaveLength(0);
      // Reintento manual
      await as(r4, async (c) => c.query("select public.retry_automation_job($1)", [job.id]));
      expect((await jobsFor(order))[0].status).toBe("pending");
      await expect(as(a4, async (c) => c.query("select public.retry_automation_job($1)", [job.id]))).rejects.toThrow(/forbidden/);
      await as(r4, async (c) => c.query("select public.cancel_automation_job($1)", [job.id]));
      expect((await jobsFor(order))[0].status).toBe("canceled");
    });

    it("registra el envío y avanza el estado de entrega sin retroceder", async () => {
      const order = await newOrder(r4, t4, cust4);
      const [job] = await jobsFor(order);
      await svc(async (c) => c.query("select * from public.claim_automation_jobs(10, $1)", [[job.id]]));
      await svc(async (c) => c.query("select public.complete_automation_job($1, 'sent', null, 'wamid.TEST1', '5493515557777', 'Hola Lucía')", [job.id]));
      const status = async () => (await as(k4, async (c) => c.query("select status from public.message_logs where provider_message_id = 'wamid.TEST1'"))).rows[0]?.status;
      expect(await status()).toBe("sent");
      await svc(async (c) => c.query("select public.record_message_status('wamid.TEST1', 'read')"));
      await svc(async (c) => c.query("select public.record_message_status('wamid.TEST1', 'delivered')"));
      expect(await status()).toBe("read");
      // Una vez cerrado no se puede volver a completar
      await expect(svc(async (c) => c.query("select public.complete_automation_job($1, 'sent', null, 'wamid.X', '1', 'x')", [job.id]))).rejects.toThrow(/job_not_processing/);
      // Quién ve los mensajes
      expect((await as(a4, async (c) => c.query("select 1 from public.message_logs"))).rows).toHaveLength(0);
      expect((await as(outsider, async (c) => c.query("select 1 from public.message_logs where tenant_id = $1", [t4]))).rows).toHaveLength(0);
    });

    it("envío manual: valida permiso, plantilla y contacto", async () => {
      const order = await newOrder(r4, t4, cust4);
      const tpl = (await one<{ id: string }>(o4, "select id from public.message_templates where tenant_id = $1 and key = 'ready'", [t4])).id;
      const id = (await one<{ id: string }>(k4, "select public.enqueue_manual_message($1, $2) id", [order, tpl])).id;
      expect((await db.query("select event, created_by from public.automation_jobs where id = $1", [id])).rows[0]).toEqual({ event: "manual", created_by: k4 });
      await expect(as(a4, async (c) => c.query("select public.enqueue_manual_message($1, $2)", [order, tpl]))).rejects.toThrow(/forbidden/);
      const tplB = (await db.query("select id from public.message_templates where tenant_id = $1 limit 1", [tenantB])).rows[0].id;
      await expect(as(k4, async (c) => c.query("select public.enqueue_manual_message($1, $2)", [order, tplB]))).rejects.toThrow(/invalid_reference/);
    });

    it("plantillas y reglas: variables válidas, claves del sistema protegidas y permisos", async () => {
      await expect(
        as(o4, async (c) => c.query("insert into public.message_templates (tenant_id, name, body) values ($1, 'Mala', 'Hola {{nombre}}')", [t4])),
      ).rejects.toThrow(/template_unknown_variable/);
      const custom = (await one<{ id: string }>(o4, "insert into public.message_templates (tenant_id, name, body) values ($1, 'Promo', 'Hola {{cliente}}, gracias!') returning id", [t4])).id;
      await expect(
        as(o4, async (c) => c.query("insert into public.message_templates (tenant_id, key, name, body) values ($1, 'x_key', 'Otra', 'Hola')", [t4])),
      ).rejects.toThrow(/permission denied/);
      await expect(as(r4, async (c) => c.query("update public.automation_rules set enabled = true where tenant_id = $1", [t4]))).resolves.toBeDefined();
      expect((await as(r4, async (c) => c.query("select 1 from public.automation_rules where tenant_id = $1", [t4]))).rows).toHaveLength(0);
      const rule = (await one<{ id: string }>(o4, "insert into public.automation_rules (tenant_id, name, event, status_filter, template_id, enabled) values ($1, 'En reparación', 'repair_status_changed', 'repairing', $2, true) returning id", [t4, custom])).id;
      await expect(
        as(o4, async (c) => c.query("insert into public.automation_rules (tenant_id, name, event, days, template_id) values ($1, 'Sin días', 'repair_status_changed', 3, $2)", [t4, custom])),
      ).rejects.toThrow(/check constraint/);
      const sysRule = (await one<{ id: string }>(o4, "select id from public.automation_rules where tenant_id = $1 and key = 'on_ready'", [t4])).id;
      await expect(as(o4, async (c) => c.query("delete from public.automation_rules where id = $1", [sysRule]))).rejects.toThrow(/system_rule/);
      await as(o4, async (c) => c.query("delete from public.automation_rules where id = $1", [rule]));
      // El token de WhatsApp no se puede leer, ni siquiera el dueño
      await expect(as(o4, async (c) => c.query("select access_token_ciphertext from public.whatsapp_accounts"))).rejects.toThrow(/permission denied/);
      expect((await one<{ status: string }>(r4, "select status from public.whatsapp_accounts where tenant_id = $1", [t4])).status).toBe("connected");
      await expect(as(o4, async (c) => c.query("select public.set_whatsapp_status($1, 'connected')", [t4]))).rejects.toThrow(/permission denied/);
    });

    it("las reglas programadas encolan una sola vez", async () => {
      await as(o4, async (c) => c.query("update public.automation_rules set enabled = true where tenant_id = $1 and key in ('ready_reminder', 'warranty_expiring')", [t4]));
      const order = await newOrder(r4, t4, cust4);
      await setPrices(o4, order, 1000, 1000);
      await moveTo(k4, order, "repairing", "ready");
      await db.query("update public.repair_status_history set created_at = now() - interval '4 days' where repair_order_id = $1 and to_status = 'ready'", [order]);
      await svc(async (c) => c.query("select public.enqueue_scheduled_automations()"));
      const again = (await svc(async (c) => c.query("select public.enqueue_scheduled_automations() n"))).rows[0].n;
      expect(again).toBe(0);
      expect((await jobsFor(order)).filter((j) => j.event === "repair_ready_reminder")).toHaveLength(1);
      // Garantía que vence en 5 días (regla: 7)
      await as(r4, async (c) => c.query("select public.register_payment($1, 1000, $2)", [order, await method(t4, "cash")]));
      await moveTo(r4, order, "delivered");
      await db.query("update public.warranties set ends_at = now() + interval '5 days' where repair_order_id = $1", [order]);
      await svc(async (c) => c.query("select public.enqueue_scheduled_automations()"));
      expect((await jobsFor(order)).filter((j) => j.event === "warranty_expiring")).toHaveLength(1);
    });

    it("desconectar WhatsApp cancela lo pendiente", async () => {
      await newOrder(r4, t4, cust4);
      await expect(as(r4, async (c) => c.query("select public.disconnect_whatsapp($1)", [t4]))).rejects.toThrow(/forbidden/);
      await as(o4, async (c) => c.query("select public.disconnect_whatsapp($1)", [t4]));
      expect((await db.query("select count(*)::int n from public.automation_jobs where tenant_id = $1 and status = 'pending'", [t4])).rows[0].n).toBe(0);
      expect((await db.query("select count(*)::int n from public.whatsapp_accounts where tenant_id = $1", [t4])).rows[0].n).toBe(0);
      const later = await newOrder(r4, t4, cust4);
      await expect(as(k4, async (c) => c.query("select public.enqueue_manual_message($1, (select id from public.message_templates where tenant_id = $2 limit 1))", [later, t4]))).rejects.toThrow(/whatsapp_not_connected/);
    });

    it("portal: enlace secreto, sin datos internos, vencible y revocable", async () => {
      const order = await newOrder(r4, t4, cust4, { diagnosis: "Pin dañado (interno)", notes: "nota interna" });
      const token = (await one<{ t: string }>(r4, "select public.create_portal_link($1, 30) t", [order])).t;
      expect(token).toMatch(/^[a-f0-9]{64}$/);
      await expect(as(a4, async (c) => c.query("select public.create_portal_link($1, 30)", [order]))).rejects.toThrow(/forbidden/);
      await expect(as(outsider, async (c) => c.query("select public.create_portal_link($1, 30)", [order]))).rejects.toThrow(/forbidden/);
      const view = (await as(null, async (c) => c.query("select public.portal_order($1) v", [token]), "anon")).rows[0].v;
      expect(view.order.device).toBe("Samsung A52 · Negro");
      expect(view.customer_first_name).toBe("Lucía");
      const raw = JSON.stringify(view);
      for (const secret of ["35123456789012", "Pin dañado", "nota interna", "Gómez"]) expect(raw).not.toContain(secret);
      // Tokens inválidos: misma respuesta (null)
      for (const bad of ["x", "a".repeat(64), "'; drop table x;--"]) {
        expect((await as(null, async (c) => c.query("select public.portal_order($1) v", [bad]), "anon")).rows[0].v).toBeNull();
      }
      // El hash no es legible para los usuarios
      await expect(as(o4, async (c) => c.query("select token_hash from public.portal_tokens"))).rejects.toThrow(/permission denied/);
      const link = (await one<{ id: string; view_count: number }>(r4, "select id, view_count from public.portal_tokens where repair_order_id = $1", [order]));
      expect(link.view_count).toBe(1);
      expect((await as(outsider, async (c) => c.query("select 1 from public.portal_tokens where repair_order_id = $1", [order]))).rows).toHaveLength(0);
      await as(r4, async (c) => c.query("select public.revoke_portal_link($1)", [link.id]));
      expect((await as(null, async (c) => c.query("select public.portal_order($1) v", [token]), "anon")).rows[0].v).toBeNull();
      // Vencido
      const t2 = (await one<{ t: string }>(r4, "select public.create_portal_link($1, 1) t", [order])).t;
      await db.query("update public.portal_tokens set expires_at = now() - interval '1 minute' where token_hash = public.hash_token($1)", [t2]);
      expect((await as(null, async (c) => c.query("select public.portal_order($1) v", [t2]), "anon")).rows[0].v).toBeNull();
      await expect(as(r4, async (c) => c.query("select public.create_portal_link($1, 365)", [order]))).rejects.toThrow(/invalid_days/);
    });

    it("notificaciones: asignación al técnico y stock bajo, cada uno ve solo las suyas", async () => {
      const order = await newOrder(r4, t4, cust4);
      await as(r4, async (c) => c.query("update public.repair_orders set technician_id = $2 where id = $1", [order, k4]));
      const mine = (await as(k4, async (c) => c.query("select id, kind, link from public.notifications where tenant_id = $1", [t4]))).rows;
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({ kind: "repair_assigned", link: `/repairs/${order}` });
      expect((await as(r4, async (c) => c.query("select 1 from public.notifications where kind = 'repair_assigned'"))).rows).toHaveLength(0);
      // Marcar como leída solo afecta las propias
      expect((await one<{ n: number }>(r4, "select public.mark_notifications_read($1, $2) n", [t4, [mine[0].id]])).n).toBe(0);
      expect((await one<{ n: number }>(k4, "select public.mark_notifications_read($1) n", [t4])).n).toBe(1);
      await expect(as(k4, async (c) => c.query("update public.notifications set read_at = null"))).rejects.toThrow(/permission denied/);
      // Stock bajo
      const prod = (await one<{ id: string }>(o4, "insert into public.products (tenant_id, name, purchase_price, sale_price, stock, min_stock) values ($1, 'Módulo X', 100, 300, 3, 2) returning id", [t4])).id;
      await as(o4, async (c) => c.query("select public.adjust_stock($1, -2, 'rotura')", [prod]));
      const low = (await as(o4, async (c) => c.query("select title from public.notifications where kind = 'low_stock'"))).rows;
      expect(low.map((x) => x.title)).toEqual(["Stock bajo: Módulo X"]);
      expect((await as(k4, async (c) => c.query("select 1 from public.notifications where kind = 'low_stock'"))).rows).toHaveLength(0);
    });
  });
});
