/**
 * Database integration tests: migrations, RLS tenant isolation, roles,
 * stock ledger, sales RPC and plan limits.
 *
 * Requires a disposable PostgreSQL (>= 15) reachable through TEST_DATABASE_URL,
 * e.g. postgres://postgres:postgres@localhost:5432/postgres
 * The suite creates and drops its own database `nexus_rls_test`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ADMIN_URL = process.env.TEST_DATABASE_URL;
const DB_NAME = "nexus_rls_test";
const root = path.resolve(import.meta.dirname, "../..");

const d = ADMIN_URL ? describe : describe.skip;

let db: Client;

type Role = "authenticated" | "anon";

async function as<T>(userId: string | null, fn: (c: Client) => Promise<T>, role: Role = "authenticated"): Promise<T> {
  await db.query("begin");
  try {
    await db.query(`set local role ${role}`);
    await db.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(userId ? { sub: userId, role } : { role }),
    ]);
    const result = await fn(db);
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function createUser(email: string): Promise<string> {
  const { rows } = await db.query("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [
    email,
    { full_name: email.split("@")[0] },
  ]);
  return rows[0].id;
}

async function addMember(orgId: string, userId: string, role: string) {
  await db.query("insert into public.memberships (org_id, user_id, role) values ($1, $2, $3)", [orgId, userId, role]);
}

let alice: string; // owner org A
let bob: string; // owner org B
let carol: string; // employee org A
let dave: string; // admin org A
let orgA: string;
let orgB: string;

d("database security & integrity", () => {
  beforeAll(async () => {
    const admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`drop database if exists ${DB_NAME} with (force)`);
    await admin.query(`create database ${DB_NAME}`);
    await admin.end();

    const url = new URL(ADMIN_URL!);
    url.pathname = `/${DB_NAME}`;
    db = new Client({ connectionString: url.toString() });
    await db.connect();

    await db.query(readFileSync(path.join(root, "tests/db/supabase-shim.sql"), "utf8"));
    const dir = path.join(root, "supabase/migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      await db.query(readFileSync(path.join(dir, file), "utf8"));
    }

    // make room for the 3 seeded members of org A on the free plan
    await db.query("update public.plans set max_users = 3 where id = 'free'");

    alice = await createUser("alice@a.test");
    bob = await createUser("bob@b.test");
    carol = await createUser("carol@a.test");
    dave = await createUser("dave@a.test");

    orgA = await as(alice, async (c) => (await c.query("select public.create_organization('Empresa A', 'empresa-a') id")).rows[0].id);
    orgB = await as(bob, async (c) => (await c.query("select public.create_organization('Empresa B', 'empresa-b') id")).rows[0].id);
    await addMember(orgA, carol, "employee");
    await addMember(orgA, dave, "admin");
  }, 60_000);

  afterAll(async () => {
    await db?.end();
  });

  it("creates profile on signup and owner membership on org creation", async () => {
    const { rows } = await db.query("select full_name from public.profiles where id = $1", [alice]);
    expect(rows[0].full_name).toBe("alice");
    const m = await db.query("select role from public.memberships where org_id = $1 and user_id = $2", [orgA, alice]);
    expect(m.rows[0].role).toBe("owner");
    const cats = await db.query("select count(*)::int n from public.categories where org_id = $1", [orgA]);
    expect(cats.rows[0].n).toBeGreaterThan(5);
  });

  it("anonymous users cannot read business data", async () => {
    await expect(as(null, (c) => c.query("select * from public.customers"), "anon")).rejects.toThrow(/permission denied/);
    const plans = await as(null, (c) => c.query("select id from public.plans"), "anon");
    expect(plans.rows.length).toBe(4);
  });

  it("isolates organizations: B cannot see or write A's data", async () => {
    await as(alice, (c) =>
      c.query("insert into public.customers (org_id, name) values ($1, 'Cliente de A')", [orgA]),
    );
    const seenByBob = await as(bob, (c) => c.query("select * from public.customers"));
    expect(seenByBob.rows).toHaveLength(0);
    const orgsSeenByBob = await as(bob, (c) => c.query("select id from public.organizations"));
    expect(orgsSeenByBob.rows.map((r) => r.id)).toEqual([orgB]);

    await expect(
      as(bob, (c) => c.query("insert into public.customers (org_id, name) values ($1, 'intruso')", [orgA])),
    ).rejects.toThrow(/row-level security/);

    const upd = await as(bob, (c) => c.query("update public.customers set name = 'hack' where org_id = $1", [orgA]));
    expect(upd.rowCount).toBe(0);
  });

  it("composite FKs block cross-tenant references even with forged ids", async () => {
    const { rows } = await as(alice, (c) => c.query("select id from public.customers where org_id = $1 limit 1", [orgA]));
    const customerA = rows[0].id;
    // Bob tries to attach A's customer to a transaction of his own org
    await expect(
      as(bob, (c) =>
        c.query("insert into public.transactions (org_id, type, amount, customer_id) values ($1, 'income', 10, $2)", [
          orgB,
          customerA,
        ]),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("org_id cannot be changed to move data between tenants", async () => {
    await addMember(orgB, alice, "admin");
    await expect(
      as(alice, (c) => c.query("update public.customers set org_id = $1 where org_id = $2", [orgB, orgA])),
    ).rejects.toThrow(/org_id_immutable/);
    await db.query("delete from public.memberships where org_id = $1 and user_id = $2", [orgB, alice]);
  });

  it("enforces role permissions (employee cannot manage products or delete customers)", async () => {
    await expect(
      as(carol, (c) => c.query("insert into public.products (org_id, name, sale_price) values ($1, 'X', 10)", [orgA])),
    ).rejects.toThrow(/row-level security/);
    const del = await as(carol, (c) => c.query("delete from public.customers where org_id = $1", [orgA]));
    expect(del.rowCount).toBe(0);
    const audit = await as(carol, (c) => c.query("select * from public.audit_logs"));
    expect(audit.rows).toHaveLength(0);
    const auditAdmin = await as(dave, (c) => c.query("select * from public.audit_logs"));
    expect(auditAdmin.rows.length).toBeGreaterThan(0);
  });

  it("only owners change roles and the last owner cannot leave", async () => {
    const r = await as(dave, (c) =>
      c.query("update public.memberships set role = 'owner' where org_id = $1 and user_id = $2", [orgA, dave]),
    );
    expect(r.rowCount).toBe(0);
    await expect(
      as(alice, (c) => c.query("delete from public.memberships where org_id = $1 and user_id = $2", [orgA, alice])),
    ).rejects.toThrow(/last_owner/);
  });

  it("stock is driven by the movement ledger and cannot be edited directly", async () => {
    const productId = await as(alice, async (c) => {
      const { rows } = await c.query(
        "insert into public.products (org_id, name, unit_cost, sale_price, stock, min_stock) values ($1, 'Café 1kg', 1000, 2500, 10, 3) returning id",
        [orgA],
      );
      return rows[0].id as string;
    });
    const initial = await db.query("select type, quantity::float q from public.inventory_movements where product_id = $1", [productId]);
    expect(initial.rows).toEqual([{ type: "initial", q: 10 }]);

    await expect(
      as(alice, (c) => c.query("update public.products set stock = 999 where id = $1", [productId])),
    ).rejects.toThrow(/stock_direct_update/);

    await as(carol, (c) =>
      c.query(
        "insert into public.inventory_movements (org_id, product_id, type, quantity, unit_cost) values ($1, $2, 'purchase', 5, 1100)",
        [orgA, productId],
      ),
    );
    const after = await db.query("select stock::float s, unit_cost::float c from public.products where id = $1", [productId]);
    expect(after.rows[0]).toEqual({ s: 15, c: 1100 });

    await expect(
      as(carol, (c) =>
        c.query(
          "insert into public.inventory_movements (org_id, product_id, type, quantity) values ($1, $2, 'adjustment_out', 100)",
          [orgA, productId],
        ),
      ),
    ).rejects.toThrow(/insufficient_stock/);
  });

  it("create_sale is atomic: items, stock, and income transaction", async () => {
    const { rows: products } = await db.query("select id from public.products where org_id = $1 and name = 'Café 1kg'", [orgA]);
    const productId = products[0].id;
    const { rows: customers } = await db.query("select id from public.customers where org_id = $1 limit 1", [orgA]);

    const saleId = await as(carol, async (c) => {
      const { rows } = await c.query("select public.create_sale($1, $2::jsonb, $3, current_date, 500, 'cash') id", [
        orgA,
        JSON.stringify([{ product_id: productId, quantity: 4 }]),
        customers[0].id,
      ]);
      return rows[0].id as string;
    });

    const sale = await db.query("select subtotal::float, total::float, cost_total::float from public.sales where id = $1", [saleId]);
    expect(sale.rows[0]).toEqual({ subtotal: 10000, total: 9500, cost_total: 4400 });
    const stock = await db.query("select stock::float s from public.products where id = $1", [productId]);
    expect(stock.rows[0].s).toBe(11);
    const tx = await db.query("select amount::float a, type from public.transactions where sale_id = $1", [saleId]);
    expect(tx.rows[0]).toEqual({ a: 9500, type: "income" });

    // insufficient stock rolls everything back
    await expect(
      as(carol, (c) =>
        c.query("select public.create_sale($1, $2::jsonb)", [orgA, JSON.stringify([{ product_id: productId, quantity: 50 }])]),
      ),
    ).rejects.toThrow(/insufficient_stock/);
    const count = await db.query("select count(*)::int n from public.sales where org_id = $1", [orgA]);
    expect(count.rows[0].n).toBe(1);

    // other tenants cannot sell A's products
    await expect(
      as(bob, (c) =>
        c.query("select public.create_sale($1, $2::jsonb)", [orgA, JSON.stringify([{ product_id: productId, quantity: 1 }])]),
      ),
    ).rejects.toThrow(/forbidden/);
    await expect(
      as(bob, (c) =>
        c.query("select public.create_sale($1, $2::jsonb)", [orgB, JSON.stringify([{ product_id: productId, quantity: 1 }])]),
      ),
    ).rejects.toThrow(/product_not_found/);

    // sale-linked income cannot be edited directly
    await expect(
      as(alice, (c) => c.query("delete from public.transactions where sale_id = $1", [saleId])),
    ).rejects.toThrow(/transaction_linked_to_sale/);

    // employees cannot void; admins can, and stock returns
    await expect(as(carol, (c) => c.query("select public.void_sale($1)", [saleId]))).rejects.toThrow(/forbidden/);
    await as(dave, (c) => c.query("select public.void_sale($1, 'error de carga')", [saleId]));
    const restored = await db.query("select stock::float s from public.products where id = $1", [productId]);
    expect(restored.rows[0].s).toBe(15);
    const txAfter = await db.query("select count(*)::int n from public.transactions where sale_id = $1", [saleId]);
    expect(txAfter.rows[0].n).toBe(0);
  });

  it("enforces plan limits for users and monthly AI quota", async () => {
    // free plan (3 users in this test); org A already has 3 members -> new invite blocked
    await expect(
      as(alice, (c) => c.query("insert into public.invitations (org_id, email, role) values ($1, 'eve@a.test', 'employee')", [orgA])),
    ).rejects.toThrow(/plan_limit_users/);

    await db.query("update public.plans set max_ai_requests_month = 2 where id = 'free'");
    await as(bob, (c) => c.query("select public.consume_quota($1, 'ai_requests')", [orgB]));
    await as(bob, (c) => c.query("select public.consume_quota($1, 'ai_requests')", [orgB]));
    await expect(as(bob, (c) => c.query("select public.consume_quota($1, 'ai_requests')", [orgB]))).rejects.toThrow(
      /plan_limit_ai_requests/,
    );
    await expect(as(alice, (c) => c.query("select public.consume_quota($1, 'ai_requests')", [orgB]))).rejects.toThrow(
      /forbidden/,
    );
  });

  it("subscriptions cannot be self-upgraded by members", async () => {
    await expect(
      as(bob, (c) => c.query("update public.subscriptions set plan = 'enterprise' where org_id = $1", [orgB])),
    ).rejects.toThrow(/permission denied/);
    const plan = await as(bob, (c) => c.query("select public.org_plan($1) p", [orgB]));
    expect(plan.rows[0].p).toBe("free");
  });

  it("invitations are accepted only by the invited email", async () => {
    await db.query("update public.plans set max_users = null where id = 'free'");
    const token = await as(bob, async (c) => {
      const { rows } = await c.query(
        "insert into public.invitations (org_id, email, role) values ($1, 'carol@a.test', 'employee') returning token",
        [orgB],
      );
      return rows[0].token as string;
    });
    await expect(as(dave, (c) => c.query("select public.accept_invitation($1)", [token]))).rejects.toThrow(
      /invitation_email_mismatch/,
    );
    await as(carol, (c) => c.query("select public.accept_invitation($1)", [token]));
    const orgs = await as(carol, (c) => c.query("select id from public.organizations order by name"));
    expect(orgs.rows.map((r) => r.id).sort()).toEqual([orgA, orgB].sort());
  });

  it("AI conversations are private per user", async () => {
    const convId = await as(alice, async (c) => {
      const { rows } = await c.query("insert into public.ai_conversations (org_id) values ($1) returning id", [orgA]);
      await c.query("insert into public.ai_messages (id, org_id, conversation_id, role, parts) values ('m1', $1, $2, 'user', '[]')", [
        orgA,
        rows[0].id,
      ]);
      return rows[0].id as string;
    });
    const seen = await as(dave, (c) => c.query("select * from public.ai_messages where conversation_id = $1", [convId]));
    expect(seen.rows).toHaveLength(0);
  });

  it("demo organization is isolated, flagged, populated and excluded from record limits", async () => {
    const erin = await createUser("erin@demo.test");
    await db.query("update public.plans set max_records = 10 where id = 'free'");
    const demoId = await as(erin, async (c) => (await c.query("select public.create_demo_organization() as id")).rows[0].id as string);
    const org = await as(erin, (c) => c.query("select is_demo, name from public.organizations where id = $1", [demoId]));
    expect(org.rows[0].is_demo).toBe(true);
    expect(org.rows[0].name).toMatch(/Demo/);
    const counts = await as(erin, (c) =>
      c.query("select (select count(*) from public.sales where org_id = $1)::int as sales, (select count(*) from public.products where org_id = $1)::int as products", [demoId]),
    );
    expect(counts.rows[0].sales).toBeGreaterThan(100);
    expect(counts.rows[0].products).toBeGreaterThan(5);
    // one demo per user
    await expect(as(erin, (c) => c.query("select public.create_demo_organization()"))).rejects.toThrow(/demo_exists/);
    // other tenants cannot see it
    const leak = await as(alice, (c) => c.query("select count(*)::int as n from public.sales where org_id = $1", [demoId]));
    expect(leak.rows[0].n).toBe(0);
    await db.query("update public.plans set max_records = 500 where id = 'free'");
  });

  it("subscriptions cannot be modified by members (billing is server-side only)", async () => {
    await expect(
      as(alice, (c) => c.query("update public.subscriptions set pending_plan = 'pro', pending_provider_subscription_id = 'x' where org_id = $1", [orgA])),
    ).rejects.toThrow(/permission denied/);
    await expect(as(alice, (c) => c.query("select * from public.payment_events"))).rejects.toThrow(/permission denied/);
  });
});
