/**
 * Tests de integración de la base de datos de KIOSKO NEXUS: migraciones,
 * aislamiento entre comercios (RLS), permisos por rol, ventas transaccionales,
 * stock, caja, finanzas, compras, notificaciones y reportes.
 *
 * Requiere un PostgreSQL (>= 15) descartable en TEST_DATABASE_URL, p. ej.
 * postgres://postgres:postgres@localhost:5432/postgres
 * La suite crea y borra su propia base `kiosko_nexus_test`.
 */
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ADMIN_URL = process.env.TEST_DATABASE_URL;
const DB_NAME = "kiosko_nexus_test";
const root = path.resolve(import.meta.dirname, "../..");
const d = ADMIN_URL ? describe : describe.skip;

let db: Client;

async function as<T>(userId: string | null, fn: (c: Client) => Promise<T>, role: "authenticated" | "anon" = "authenticated"): Promise<T> {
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

const one = async <T = Record<string, unknown>>(userId: string, sql: string, params: unknown[] = []) =>
  as(userId, async (c) => (await c.query(sql, params)).rows[0] as T);

async function createUser(email: string): Promise<string> {
  const { rows } = await db.query("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, { full_name: email.split("@")[0] }]);
  return rows[0].id;
}

const num = (v: unknown) => Number(v);

let owner: string; // administrador comercio A
let manager: string; // encargado comercio A
let cajero: string; // segundo encargado del comercio A (se le quitan permisos en las pruebas)
let outsider: string; // administrador comercio B
let orgA: string;
let orgB: string;
let register: string;
let session: string;
let cash: string;
let transfer: string;
let card: string;
let coca: string; // $1500, costo $1000
let alfajor: string; // $800, costo $500

async function method(org: string, kind: string) {
  const { rows } = await db.query("select id from public.payment_methods where org_id = $1 and kind = $2 order by sort_order limit 1", [org, kind]);
  return rows[0].id as string;
}

async function stock(id: string) {
  const { rows } = await db.query("select stock from public.products where id = $1", [id]);
  return num(rows[0].stock);
}

async function expected(sessionId: string) {
  const r = await one<{ v: string }>(owner, "select public.cash_expected($1) v", [sessionId]);
  return num(r.v);
}

const sale = (userId: string, items: unknown[], payments: unknown[], extra: { discount?: number; uuid?: string } = {}) =>
  one<{ r: { id: string; number: number; total: number; change: number; duplicate: boolean } }>(
    userId,
    "select public.create_sale($1, $2, $3, $4, $5) r",
    [orgA, extra.uuid ?? randomUUID(), JSON.stringify(items), JSON.stringify(payments), extra.discount ?? 0],
  ).then((x) => x.r);

/** El administrador quita o devuelve un permiso al rol Encargado. */
const revoke = (permission: string) =>
  as(owner, (c) => c.query("delete from public.role_permissions where org_id = $1 and role = 'manager' and permission = $2", [orgA, permission]));
const grant = (permission: string) =>
  as(owner, (c) => c.query("insert into public.role_permissions (org_id, role, permission) values ($1, 'manager', $2) on conflict do nothing", [orgA, permission]));

d("KIOSKO NEXUS — base de datos", () => {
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

    owner = await createUser("duenio@a.test");
    manager = await createUser("encargado@a.test");
    cajero = await createUser("turno@a.test");
    outsider = await createUser("otro@b.test");

    orgA = (await one<{ id: string }>(owner, "select public.create_organization('Kiosco Central', 'kiosco-central') id")).id;
    orgB = (await one<{ id: string }>(outsider, "select public.create_organization('Kiosco B', 'kiosco-b') id")).id;
    await db.query("insert into public.memberships (org_id, user_id, role) values ($1, $2, 'manager'), ($1, $3, 'manager')", [orgA, manager, cajero]);

    cash = await method(orgA, "cash");
    transfer = await method(orgA, "transfer");
    card = await method(orgA, "card");
    register = (await db.query("select id from public.cash_registers where org_id = $1", [orgA])).rows[0].id;

    coca = (
      await one<{ id: string }>(manager, "insert into public.products (org_id, name, barcode, cost_price, sale_price, min_stock) values ($1, 'Coca-Cola 500 ml', '7790895000997', 1000, 1500, 5) returning id", [orgA])
    ).id;
    alfajor = (
      await one<{ id: string }>(manager, "insert into public.products (org_id, name, cost_price, sale_price, min_stock, tracks_expiry) values ($1, 'Alfajor triple', 500, 800, 3, true) returning id", [orgA])
    ).id;
    await one(manager, "select public.adjust_stock($1, $2, 'entry', 20, 'Stock inicial')", [orgA, coca]);
    await one(manager, "select public.adjust_stock($1, $2, 'entry', 10, 'Stock inicial', 500, 'L1', (current_date + 2))", [orgA, alfajor]);
    await one(manager, "select public.adjust_stock($1, $2, 'entry', 10, 'Stock inicial', 500, 'L2', (current_date + 60))", [orgA, alfajor]);
  }, 60_000);

  afterAll(async () => {
    await db?.end();
  });

  describe("alta del comercio y permisos", () => {
    it("crea administrador, permisos por rol, medios de pago, categorías y caja", async () => {
      const m = await db.query("select role from public.memberships where org_id = $1 and user_id = $2", [orgA, owner]);
      expect(m.rows[0].role).toBe("admin");
      const counts = await db.query(
        `select (select count(*) from public.payment_methods where org_id = $1)::int pm,
                (select count(*) from public.finance_categories where org_id = $1)::int fc,
                (select count(*) from public.categories where org_id = $1)::int cat,
                (select count(*) from public.role_permissions where org_id = $1 and role = 'manager')::int mgr,
                (select timezone from public.organizations where id = $1) tz,
                (select currency from public.organizations where id = $1) cur`,
        [orgA],
      );
      expect(counts.rows[0]).toMatchObject({ pm: 5, fc: 11, cat: 8, mgr: 16, tz: "America/Argentina/Cordoba", cur: "ARS" });
    });

    it("asigna código interno automático y carga el stock inicial como movimiento", async () => {
      const p = await db.query("select code, stock from public.products where id = $1", [coca]);
      expect(p.rows[0].code).toMatch(/^P-\d{5}$/);
      expect(num(p.rows[0].stock)).toBe(20);
      const mv = await db.query("select type, quantity, stock_after from public.stock_movements where product_id = $1", [coca]);
      expect(mv.rows).toEqual([{ type: "entry", quantity: "20.000", stock_after: "20.000" }]);
    });

    it("el stock nunca se edita directamente", async () => {
      await expect(as(owner, (c) => c.query("update public.products set stock = 999 where id = $1", [coca]))).rejects.toThrow(/permission denied/);
      const p = await one<{ stock: string }>(manager, "insert into public.products (org_id, name, sale_price) values ($1, 'Chicle', 100) returning stock", [orgA]);
      expect(num(p.stock)).toBe(0);
    });

    it("sin el permiso, el encargado no edita productos ni ajusta stock", async () => {
      await revoke("products:manage");
      await revoke("inventory:adjust");
      await expect(as(cajero, (c) => c.query("update public.products set sale_price = 1 where id = $1", [coca]))).resolves.toMatchObject({ rowCount: 0 });
      await expect(one(cajero, "select public.adjust_stock($1, $2, 'entry', 5, 'x')", [orgA, coca])).rejects.toThrow(/forbidden/);
      await grant("products:manage");
    });

    it("los permisos son configurables por el administrador", async () => {
      await grant("inventory:adjust");
      await expect(one(cajero, "select public.adjust_stock($1, $2, 'adjustment', 1, 'Conteo')", [orgA, coca])).resolves.toBeTruthy();
      await one(cajero, "select public.adjust_stock($1, $2, 'adjustment', -1, 'Revierte conteo')", [orgA, coca]);
      // Un encargado no puede otorgarse permisos ni ascender a administrador
      await expect(as(manager, (c) => c.query("insert into public.role_permissions (org_id, role, permission) values ($1, 'manager', 'audit:view')", [orgA]))).rejects.toThrow(
        /row-level security/,
      );
      const r = await as(manager, (c) => c.query("update public.memberships set role = 'admin' where org_id = $1 and user_id = $2", [orgA, manager]));
      expect(r.rowCount).toBe(0);
    });

    it("no se puede dejar al comercio sin administrador", async () => {
      await expect(as(owner, (c) => c.query("update public.memberships set role = 'manager' where org_id = $1 and user_id = $2", [orgA, owner]))).rejects.toThrow(/last_admin/);
    });
  });

  describe("aislamiento entre comercios (RLS)", () => {
    it("un usuario de otro comercio no ve ni modifica datos ajenos", async () => {
      const seen = await as(outsider, (c) => c.query("select id from public.products where org_id = $1", [orgA]));
      expect(seen.rowCount).toBe(0);
      const upd = await as(outsider, (c) => c.query("update public.products set sale_price = 1 where id = $1", [coca]));
      expect(upd.rowCount).toBe(0);
      await expect(as(outsider, (c) => c.query("insert into public.products (org_id, name, sale_price) values ($1, 'Intruso', 1)", [orgA]))).rejects.toThrow(/row-level security/);
      await expect(one(outsider, "select public.adjust_stock($1, $2, 'entry', 5, 'x')", [orgA, coca])).rejects.toThrow(/forbidden/);
      await expect(one(outsider, "select public.sales_report($1, current_date, current_date)", [orgA])).rejects.toThrow(/forbidden/);
      const peek = await one<{ v: string }>(outsider, "select public.cash_expected($1) v", [session]);
      expect(num(peek.v)).toBe(0);
      // y el dueño del comercio A tampoco ve los datos del comercio B
      const mine = await as(owner, (c) => c.query("select id from public.payment_methods where org_id = $1", [orgB]));
      expect(mine.rowCount).toBe(0);
    });

    it("los anónimos no acceden a nada", async () => {
      await expect(as(null, (c) => c.query("select * from public.products"), "anon")).rejects.toThrow(/permission denied/);
    });

    it("las funciones internas no se pueden invocar directamente", async () => {
      await expect(one(owner, "select public.apply_stock_movement($1, $2, 'entry', 100)", [orgA, coca])).rejects.toThrow(/permission denied/);
    });
  });

  describe("caja y ventas", () => {
    it("no se puede vender con la caja cerrada", async () => {
      await expect(sale(cajero, [{ product_id: coca, quantity: 1 }], [{ method_id: cash, amount: 1500 }])).rejects.toThrow(/cash_closed/);
    });

    it("abre la caja con saldo inicial (una sola sesión abierta por caja)", async () => {
      session = (await one<{ id: string }>(cajero, "select public.open_cash_session($1, $2, 5000) id", [orgA, register])).id;
      expect(await expected(session)).toBe(5000);
      await expect(one(cajero, "select public.open_cash_session($1, $2, 0)", [orgA, register])).rejects.toThrow(/cash_already_open/);
    });

    it("registra una venta en efectivo con vuelto: stock, caja y finanzas en una transacción", async () => {
      const r = await sale(cajero, [{ product_id: coca, quantity: 2 }, { product_id: alfajor, quantity: 1 }], [{ method_id: cash, amount: 5000 }]);
      expect(num(r.total)).toBe(3800);
      expect(num(r.change)).toBe(1200);
      expect(await stock(coca)).toBe(18);
      expect(await stock(alfajor)).toBe(19);
      expect(await expected(session)).toBe(8800);
      const s = await db.query("select subtotal, total, cost_total, gross_profit, local_date from public.sales where id = $1", [r.id]);
      expect(s.rows[0]).toMatchObject({ subtotal: "3800.00", total: "3800.00", cost_total: "2500.00", gross_profit: "1300.00" });
      const f = await db.query("select sum(amount) v from public.finance_movements where source = 'sale' and source_id = $1", [r.id]);
      expect(num(f.rows[0].v)).toBe(3800);
    });

    it("consume los lotes por FEFO (primero vence, primero sale)", async () => {
      const lots = await db.query("select lot_code, quantity_remaining from public.product_lots where product_id = $1 order by expires_on", [alfajor]);
      expect(lots.rows).toEqual([
        { lot_code: "L1", quantity_remaining: "9.000" },
        { lot_code: "L2", quantity_remaining: "10.000" },
      ]);
    });

    it("toma precios de la base, nunca del cliente", async () => {
      const r = await sale(cajero, [{ product_id: coca, quantity: 1, unit_price: 1 }], [{ method_id: transfer, amount: 1500 }]);
      expect(num(r.total)).toBe(1500);
    });

    it("permite pagos combinados; solo el efectivo da vuelto", async () => {
      const before = await expected(session);
      const r = await sale(cajero, [{ product_id: coca, quantity: 2 }], [
        { method_id: card, amount: 1000 },
        { method_id: cash, amount: 2500 },
      ]);
      expect(num(r.change)).toBe(500);
      expect(await expected(session)).toBe(before + 2000);
      const pays = await db.query("select amount, tendered from public.sale_payments where sale_id = $1 order by amount", [r.id]);
      expect(pays.rows).toEqual([
        { amount: "1000.00", tendered: "1000.00" },
        { amount: "2000.00", tendered: "2500.00" },
      ]);
      await expect(sale(cajero, [{ product_id: coca, quantity: 1 }], [{ method_id: card, amount: 2000 }])).rejects.toThrow(/overpayment_non_cash/);
      await expect(sale(cajero, [{ product_id: coca, quantity: 1 }], [{ method_id: cash, amount: 100 }])).rejects.toThrow(/insufficient_payment/);
    });

    it("es idempotente: reenviar la misma venta no la duplica", async () => {
      const uuid = randomUUID();
      const a = await sale(cajero, [{ product_id: coca, quantity: 1 }], [{ method_id: transfer, amount: 1500 }], { uuid });
      const stockAfter = await stock(coca);
      const b = await sale(cajero, [{ product_id: coca, quantity: 1 }], [{ method_id: transfer, amount: 1500 }], { uuid });
      expect(b.id).toBe(a.id);
      expect(b.duplicate).toBe(true);
      expect(await stock(coca)).toBe(stockAfter);
    });

    it("no permite vender sin stock y no deja nada a medias", async () => {
      const before = await stock(alfajor);
      const exp = await expected(session);
      await expect(sale(cajero, [{ product_id: alfajor, quantity: 1 }, { product_id: coca, quantity: 999 }], [{ method_id: cash, amount: 10_000_000 }])).rejects.toThrow(
        /insufficient_stock: Coca-Cola/,
      );
      expect(await stock(alfajor)).toBe(before);
      expect(await expected(session)).toBe(exp);
    });

    it("los descuentos requieren permiso", async () => {
      await revoke("pos:discount");
      await expect(sale(cajero, [{ product_id: coca, quantity: 1 }], [{ method_id: cash, amount: 1500 }], { discount: 100 })).rejects.toThrow(/pos:discount/);
      await grant("pos:discount");
      const r = await sale(manager, [{ product_id: coca, quantity: 1, discount: 50 }], [{ method_id: cash, amount: 1400 }], { discount: 50 });
      expect(num(r.total)).toBe(1400);
    });

    it("permite ítems varios sin producto (sin mover stock)", async () => {
      const r = await sale(cajero, [{ description: "Carga SUBE", unit_price: 2000, quantity: 1 }], [{ method_id: cash, amount: 2000 }]);
      expect(num(r.total)).toBe(2000);
    });

    it("sin \"ver todas las ventas\" cada uno ve solo las suyas", async () => {
      await revoke("sales:view_all");
      const e = await as(cajero, (c) => c.query("select distinct created_by from public.sales"));
      expect(e.rows.map((r) => r.created_by)).toEqual([cajero]);
      await grant("sales:view_all");
      const m = await as(manager, (c) => c.query("select count(distinct created_by)::int n from public.sales"));
      expect(m.rows[0].n).toBe(2);
    });

    it("anula una venta con permiso y motivo: devuelve stock, caja y finanzas", async () => {
      const r = await sale(cajero, [{ product_id: coca, quantity: 3 }], [{ method_id: cash, amount: 4500 }]);
      const st = await stock(coca);
      const exp = await expected(session);
      await revoke("sales:cancel");
      await expect(one(cajero, "select public.cancel_sale($1, $2, 'error de carga')", [orgA, r.id])).rejects.toThrow(/forbidden/);
      await grant("sales:cancel");
      await expect(one(manager, "select public.cancel_sale($1, $2, 'x')", [orgA, r.id])).rejects.toThrow(/reason_required/);
      await one(manager, "select public.cancel_sale($1, $2, 'Error de carga del cajero')", [orgA, r.id]);
      expect(await stock(coca)).toBe(st + 3);
      expect(await expected(session)).toBe(exp - 4500);
      const f = await db.query("select coalesce(sum(amount), 0) v from public.finance_movements where source_id = $1", [r.id]);
      expect(num(f.rows[0].v)).toBe(0);
      const s = await db.query("select status, cancel_reason, cancelled_by from public.sales where id = $1", [r.id]);
      expect(s.rows[0]).toMatchObject({ status: "cancelled", cancel_reason: "Error de carga del cajero", cancelled_by: manager });
      await expect(one(manager, "select public.cancel_sale($1, $2, 'otra vez más')", [orgA, r.id])).rejects.toThrow(/already_cancelled/);
      const audit = await db.query("select count(*)::int n from public.audit_logs where org_id = $1 and action = 'sale.cancel'", [orgA]);
      expect(audit.rows[0].n).toBe(1);
    });

    it("las ventas y los movimientos son inmutables", async () => {
      await expect(db.query("update public.stock_movements set quantity = 1")).rejects.toThrow(/immutable_record/);
      await expect(db.query("delete from public.cash_movements")).rejects.toThrow(/immutable_record/);
      await expect(db.query("update public.sales set total = 1")).rejects.toThrow(/immutable_record/);
    });
  });

  describe("compras", () => {
    it("recibir una compra suma stock con lote, actualiza el costo y el costo por proveedor", async () => {
      const supplier = (await one<{ id: string }>(manager, "insert into public.suppliers (org_id, name) values ($1, 'Distribuidora Sur') returning id", [orgA])).id;
      const before = await stock(coca);
      const r = await one<{ r: { id: string; total: number } }>(
        manager,
        "select public.create_purchase($1, $2, $3, $4, true, true, 'A-0001-123', current_date, null, null, 5000, $5, true) r",
        [orgA, randomUUID(), supplier, JSON.stringify([{ product_id: coca, quantity: 12, unit_cost: 1100, expires_on: "2027-06-30" }]), cash],
      );
      expect(num(r.r.total)).toBe(13200);
      expect(await stock(coca)).toBe(before + 12);
      const p = await db.query("select cost_price from public.products where id = $1", [coca]);
      expect(num(p.rows[0].cost_price)).toBe(1100);
      const ps = await db.query("select last_cost from public.product_suppliers where product_id = $1 and supplier_id = $2", [coca, supplier]);
      expect(num(ps.rows[0].last_cost)).toBe(1100);
      const pur = await db.query("select paid_amount, status from public.purchases where id = $1", [r.r.id]);
      expect(pur.rows[0]).toMatchObject({ paid_amount: "5000.00", status: "received" });
      const lot = await db.query("select purchase_id from public.product_lots where product_id = $1 and expires_on = '2027-06-30'", [coca]);
      expect(lot.rows[0].purchase_id).toBe(r.r.id);
    });
  });

  describe("cierre de caja", () => {
    it("los gastos y retiros mueven el cajón; los gastos también van a finanzas", async () => {
      const exp = await expected(session);
      await one(cajero, "select public.register_cash_movement($1, $2, 'expense', 300, 'Bolsas y artículos de limpieza')", [orgA, session]);
      await one(cajero, "select public.register_cash_movement($1, $2, 'withdrawal', 1000, 'Retiro a caja fuerte')", [orgA, session]);
      expect(await expected(session)).toBe(exp - 1300);
      await expect(one(cajero, "select public.register_cash_movement($1, $2, 'withdrawal', 99999999, 'Demasiado')", [orgA, session])).rejects.toThrow(/insufficient_cash/);
    });

    it("cierra con arqueo: exige nota si hay diferencia y la registra", async () => {
      const exp = await expected(session);
      await expect(one(cajero, "select public.close_cash_session($1, $2, $3)", [orgA, session, exp - 100])).rejects.toThrow(/difference_requires_note/);
      const r = await one<{ r: { difference: number; summary: { sales_count: number } } }>(cajero, "select public.close_cash_session($1, $2, $3, 'Faltan 100, se revisará') r", [orgA, session, exp - 100]);
      expect(num(r.r.difference)).toBe(-100);
      expect(r.r.summary.sales_count).toBeGreaterThan(0);
      await expect(sale(cajero, [{ product_id: coca, quantity: 1 }], [{ method_id: cash, amount: 1500 }])).rejects.toThrow(/cash_closed/);
    });
  });

  describe("notificaciones y reportes", () => {
    it("detecta stock bajo, vencimientos y diferencias de caja; se resuelven solas", async () => {
      // Rotura de 17 unidades del lote L2: queda stock bajo (2 ≤ 3) y el lote L1 por vencer
      await one(manager, "select public.adjust_stock($1, $2, 'loss', 17, 'Rotura de caja', null, null, null, (select id from public.product_lots where lot_code = 'L2'))", [orgA, alfajor]);
      expect(await stock(alfajor)).toBe(2);
      await one(owner, "select public.refresh_notifications($1, true)", [orgA]);
      const n = await db.query("select kind from public.notifications where org_id = $1 and resolved_at is null order by kind", [orgA]);
      const kinds = n.rows.map((r) => r.kind);
      expect(kinds).toEqual(expect.arrayContaining(["low_stock", "expiring", "cash_difference"]));
      await one(manager, "select public.adjust_stock($1, $2, 'entry', 20, 'Reposición')", [orgA, alfajor]);
      await one(owner, "select public.refresh_notifications($1, true)", [orgA]);
      const low = await db.query("select count(*)::int n from public.notifications where org_id = $1 and kind = 'low_stock' and resolved_at is null", [orgA]);
      expect(low.rows[0].n).toBe(0);
      const other = await as(outsider, (c) => c.query("select count(*)::int n from public.notifications"));
      expect(other.rows[0].n).toBe(0);
    });

    it("el reporte separa facturación, costo, ganancia bruta y egresos", async () => {
      const r = await one<{ r: Record<string, unknown> }>(owner, "select public.sales_report($1, (current_date - 1), (current_date + 1)) r", [orgA]);
      const totals = await db.query("select sum(total) t, sum(cost_total) c from public.sales where org_id = $1 and status = 'completed'", [orgA]);
      expect(num(r.r.sales_total)).toBe(num(totals.rows[0].t));
      expect(num(r.r.gross_profit)).toBe(num(totals.rows[0].t) - num(totals.rows[0].c));
      expect(num(r.r.operating_expense_total)).toBe(300);
      expect(num(r.r.expense_total)).toBe(5300); // gasto de caja + pago de la compra
      expect((r.r.top_products as unknown[]).length).toBeGreaterThan(0);
      await revoke("dashboard:view");
      await revoke("stats:view");
      await expect(one(cajero, "select public.sales_report($1, current_date, current_date)", [orgA])).rejects.toThrow(/forbidden/);
      await grant("dashboard:view");
      await grant("stats:view");
    });

    it("el panorama de inventario refleja stock bajo, vencimientos y oculta el costo a quien no debe verlo", async () => {
      const r = await one<{ r: Record<string, unknown> }>(manager, "select public.inventory_overview($1) r", [orgA]);
      const low = r.r.low_stock as { id: string; stock: number; min_stock: number }[];
      for (const p of low) expect(num(p.stock)).toBeLessThanOrEqual(num(p.min_stock) || 0);
      expect(num(r.r.stock_value_sale)).toBeGreaterThan(0);
      expect(r.r.stock_value_cost).not.toBeNull();
      await revoke("products:view_cost");
      const e = await one<{ r: Record<string, unknown> }>(cajero, "select public.inventory_overview($1) r", [orgA]);
      expect(e.r.stock_value_cost).toBeNull();
      await grant("products:view_cost");
      await expect(one(outsider, "select public.inventory_overview($1)", [orgA])).rejects.toThrow(/forbidden/);
    });

    it("audita quién hizo cada operación", async () => {
      const a = await db.query("select actor_id from public.audit_logs where org_id = $1 and action = 'sale.create' limit 1", [orgA]);
      expect([cajero, manager]).toContain(a.rows[0].actor_id);
      const prod = await db.query("select count(*)::int n from public.audit_logs where entity = 'products' and action = 'update'");
      expect(prod.rows[0].n).toBe(1); // solo el cambio de costo por la compra; las ventas no ensucian la auditoría
    });
  });

  describe("compras: pedidos, pagos parciales y deuda", () => {
    let supplier: string;
    let order: string;
    let session2: string;

    it("un pedido no mueve stock hasta recibirlo y queda con saldo pendiente", async () => {
      supplier = (await one<{ id: string }>(manager, "insert into public.suppliers (org_id, name) values ($1, 'Mayorista Norte') returning id", [orgA])).id;
      const before = await stock(coca);
      const r = await one<{ r: { id: string; total: number } }>(
        manager,
        "select public.create_purchase($1, $2, $3, $4, false, true, null, null, (current_date + 15)) r",
        [orgA, randomUUID(), supplier, JSON.stringify([{ product_id: coca, quantity: 6, unit_cost: 950 }])],
      );
      order = r.r.id;
      expect(num(r.r.total)).toBe(5700);
      expect(await stock(coca)).toBe(before);
      const p = await db.query("select status, balance from public.purchases where id = $1", [order]);
      expect(p.rows[0]).toMatchObject({ status: "ordered", balance: "5700.00" });
    });

    it("registra pagos parciales sin pasarse de la deuda y los lleva a finanzas", async () => {
      session2 = (await one<{ id: string }>(manager, "select public.open_cash_session($1, $2, 10000) id", [orgA, register])).id;
      const fin = await db.query("select count(*)::int n from public.finance_movements where org_id = $1 and source = 'supplier_payment'", [orgA]);
      await one(manager, "select public.register_supplier_payment($1, $2, 2000, $3, true, 'Seña', $4)", [orgA, order, cash, session2]);
      expect(await expected(session2)).toBe(8000);
      await one(manager, "select public.register_supplier_payment($1, $2, 1000, $3)", [orgA, order, transfer]);
      await expect(one(manager, "select public.register_supplier_payment($1, $2, 5000, $3)", [orgA, order, transfer])).rejects.toThrow(/payment_exceeds_debt/);
      await expect(one(manager, "select public.register_supplier_payment($1, $2, 99999, $3, true, null, $4)", [orgA, order, cash, session2])).rejects.toThrow(/payment_exceeds_debt|insufficient_cash/);
      const p = await db.query("select paid_amount, balance from public.purchases where id = $1", [order]);
      expect(p.rows[0]).toMatchObject({ paid_amount: "3000.00", balance: "2700.00" });
      const fin2 = await db.query("select count(*)::int n from public.finance_movements where org_id = $1 and source = 'supplier_payment'", [orgA]);
      expect(fin2.rows[0].n).toBe(fin.rows[0].n + 2);
    });

    it("no se cancela un pedido con pagos; al recibirlo suma stock", async () => {
      await expect(one(manager, "select public.cancel_purchase($1, $2, 'ya no')", [orgA, order])).rejects.toThrow(/invalid_status/);
      const before = await stock(coca);
      await one(manager, "select public.receive_purchase($1, $2, false)", [orgA, order]);
      expect(await stock(coca)).toBe(before + 6);
      await expect(one(manager, "select public.receive_purchase($1, $2)", [orgA, order])).rejects.toThrow(/invalid_status/);
    });

    it("un pedido sin pagos se cancela y deja de contar como deuda", async () => {
      const r = await one<{ r: { id: string } }>(manager, "select public.create_purchase($1, $2, $3, $4, false) r", [
        orgA,
        randomUUID(),
        supplier,
        JSON.stringify([{ product_id: alfajor, quantity: 10, unit_cost: 450 }]),
      ]);
      await one(manager, "select public.cancel_purchase($1, $2, 'El proveedor no tenía')", [orgA, r.r.id]);
      const p = await db.query("select status, balance from public.purchases where id = $1", [r.r.id]);
      expect(p.rows[0]).toMatchObject({ status: "cancelled", balance: "0.00" });
      await expect(one(manager, "select public.register_supplier_payment($1, $2, 100, $3)", [orgA, r.r.id, transfer])).rejects.toThrow(/invalid_status/);
    });

    it("sin el permiso de compras no se registran ni se ven compras", async () => {
      await revoke("purchases:manage");
      await revoke("finance:view");
      await expect(
        one(cajero, "select public.create_purchase($1, $2, $3, $4)", [orgA, randomUUID(), supplier, JSON.stringify([{ product_id: coca, quantity: 1, unit_cost: 1 }])]),
      ).rejects.toThrow(/forbidden/);
      const seen = await as(cajero, (c) => c.query("select count(*)::int n from public.purchases"));
      expect(seen.rows[0].n).toBe(0);
      await grant("purchases:manage");
      await grant("finance:view");
      const other = await as(outsider, (c) => c.query("select count(*)::int n from public.purchases"));
      expect(other.rows[0].n).toBe(0);
    });

    it("finanzas: movimientos manuales con permiso, anulación por contraasiento y caja", async () => {
      const rent = (await db.query("select id from public.finance_categories where org_id = $1 and system_key = 'rent'", [orgA])).rows[0].id;
      const sales = (await db.query("select id from public.finance_categories where org_id = $1 and system_key = 'sales'", [orgA])).rows[0].id;
      // El encargado no tiene finance:manage por defecto
      await expect(one(manager, "select public.record_finance_movement($1, 'expense', $2, 50000, null, current_date, 'Alquiler')", [orgA, rent])).rejects.toThrow(/forbidden/);
      await expect(one(owner, "select public.record_finance_movement($1, 'expense', $2, 100, null, current_date, 'Mal')", [orgA, sales])).rejects.toThrow(/invalid_category/);
      await expect(one(owner, "select public.record_finance_movement($1, 'expense', $2, 100, null, (current_date + 10), 'Futuro')", [orgA, rent])).rejects.toThrow(/invalid_date/);
      const id = (await one<{ id: string }>(owner, "select public.record_finance_movement($1, 'expense', $2, 3000, $3, current_date, 'Alquiler de diciembre', true, $4) id", [orgA, rent, cash, session2])).id;
      expect(await expected(session2)).toBe(5000);
      await expect(one(owner, "select public.void_finance_movement($1, $2, 'x')", [orgA, id])).rejects.toThrow(/reason_required/);
      await one(owner, "select public.void_finance_movement($1, $2, 'Cargado por error')", [orgA, id]);
      expect(await expected(session2)).toBe(8000);
      const net = await db.query("select sum(amount) s from public.finance_movements where id = $1 or reverses_id = $1", [id]);
      expect(num(net.rows[0].s)).toBe(0);
      await expect(one(owner, "select public.void_finance_movement($1, $2, 'Otra vez')", [orgA, id])).rejects.toThrow(/already_voided/);
      const auto = (await db.query("select id from public.finance_movements where org_id = $1 and source = 'sale' limit 1", [orgA])).rows[0].id;
      await expect(one(owner, "select public.void_finance_movement($1, $2, 'No corresponde')", [orgA, auto])).rejects.toThrow(/void_from_source/);
    });

    it("las categorías del sistema no se borran; las propias sí", async () => {
      const sys = await as(owner, (c) => c.query("delete from public.finance_categories where org_id = $1 and system_key = 'rent'", [orgA]));
      expect(sys.rowCount).toBe(0);
      await as(owner, (c) => c.query("insert into public.finance_categories (org_id, kind, name) values ($1, 'expense', 'Mantenimiento')", [orgA]));
      const del = await as(owner, (c) => c.query("delete from public.finance_categories where org_id = $1 and name = 'Mantenimiento'", [orgA]));
      expect(del.rowCount).toBe(1);
      await expect(as(manager, (c) => c.query("insert into public.finance_categories (org_id, kind, name) values ($1, 'expense', 'Otra')", [orgA]))).rejects.toThrow(/row-level security/);
    });
  });

  describe("estadísticas y NEXUS AI", () => {
    const today = () => db.query("select public.org_local_date($1, now()) d", [orgA]).then((r) => r.rows[0].d as string);

    it("product_stats: ranking con ganancia solo si se ven costos, y sin acceso entre comercios", async () => {
      const d = await today();
      const s = (await one<{ r: { products: { id: string; quantity: number; revenue: number; profit: number | null }[]; not_sold: unknown[]; view_cost: boolean } }>(owner, "select public.product_stats($1, $2::date - 6, $2::date) r", [orgA, d])).r;
      expect(s.view_cost).toBe(true);
      const c = s.products.find((p) => p.id === coca)!;
      expect(num(c.quantity)).toBeGreaterThan(0);
      expect(c.profit).not.toBeNull();
      await revoke("products:view_cost");
      const m = (await one<{ r: { products: { profit: number | null }[]; view_cost: boolean } }>(manager, "select public.product_stats($1, $2::date - 6, $2::date) r", [orgA, d])).r;
      expect(m.view_cost).toBe(false);
      expect(m.products.every((p) => p.profit === null)).toBe(true);
      await grant("products:view_cost");
      await expect(one(outsider, "select public.product_stats($1, current_date - 6, current_date)", [orgA])).rejects.toThrow(/forbidden/);
      await revoke("stats:view");
      await revoke("dashboard:view");
      await expect(one(cajero, "select public.product_stats($1, current_date - 6, current_date)", [orgA])).rejects.toThrow(/forbidden/);
      await grant("stats:view");
      await grant("dashboard:view");
    });

    it("ai_messages: cada uno ve lo suyo, se oculta sin borrar y cuenta para el límite diario", async () => {
      await as(manager, (c) => c.query("insert into public.ai_messages (org_id, question, answer, status) values ($1, '¿Cuánto vendí hoy?', 'Vendiste $ 1.500,00.', 'ok')", [orgA]));
      await expect(as(manager, (c) => c.query("insert into public.ai_messages (org_id, question, status) values ($1, 'x', 'ok')", [orgA]))).rejects.toThrow(/check constraint/);
      const usage = await one<{ n: number }>(manager, "select public.ai_usage_today($1) n", [orgA]);
      expect(usage.n).toBe(1);
      const others = await as(cajero, (c) => c.query("select count(*)::int n from public.ai_messages"));
      expect(others.rows[0].n).toBe(0);
      await expect(one(outsider, "select public.ai_usage_today($1)", [orgA])).rejects.toThrow(/forbidden/);
      await expect(as(manager, (c) => c.query("delete from public.ai_messages where org_id = $1", [orgA]))).rejects.toThrow(/permission denied/);
      await expect(as(manager, (c) => c.query("update public.ai_messages set answer = 'otra' where org_id = $1", [orgA]))).rejects.toThrow(/permission denied/);
      const hidden = await as(manager, (c) => c.query("update public.ai_messages set hidden_at = now() where org_id = $1 and hidden_at is null", [orgA]));
      expect(hidden.rowCount).toBe(1);
      expect((await one<{ n: number }>(manager, "select public.ai_usage_today($1) n", [orgA])).n).toBe(1);
      await revoke("ai:use");
      await expect(as(cajero, (c) => c.query("insert into public.ai_messages (org_id, question, answer) values ($1, 'hola', 'chau')", [orgA]))).rejects.toThrow(/row-level security/);
      await expect(one(cajero, "select public.ai_usage_today($1)", [orgA])).rejects.toThrow(/forbidden/);
      await grant("ai:use");
    });
  });
});
