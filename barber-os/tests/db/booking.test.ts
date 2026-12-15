/**
 * Fase 2 — motor de disponibilidad, reserva pública sin cuenta, anti-abuso,
 * cancelación/reprogramación por token, lista de espera y métricas de CRM.
 * Requiere TEST_DATABASE_URL (ver tenancy.test.ts).
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { ADMIN_URL, as, count, createTestDatabase, createUser, dropTestDatabase, one } from "./helpers";

const DB = "barber_os_booking_test";
const TZ = "America/Argentina/Buenos_Aires";
const SLUG = "corte-fino";
const d = ADMIN_URL ? describe : describe.skip;

let db: Client;
let owner: string, barber: string, stranger: string;
let tenant: string, corte: string, barba: string, e1: string, e2: string;

const day = addDays(todayIn(TZ), 1); // mañana en Buenos Aires
const day2 = addDays(todayIn(TZ), 2);
const day3 = addDays(todayIn(TZ), 3);
const at = (hhmm: string, date = day) => new Date(`${date}T${hhmm}:00-03:00`).toISOString();
const hhmm = (iso: string | Date) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

async function slots(employee: string | null, service = corte, date = day) {
  const { rows } = await as(db, null, (c) => c.query<{ starts_at: Date; employee_ids: string[] }>("select * from public.public_available_slots($1, $2, $3, $4)", [SLUG, service, employee, date]));
  return rows.map((r) => ({ time: hhmm(r.starts_at), employees: r.employee_ids }));
}

async function book(phone: string, time: string, employee: string | null = null, extra: { consent?: boolean; name?: string; date?: string } = {}) {
  return as(db, null, (c) =>
    one<{ r: { appointment_id: string; token: string; employee: string; status: string } }>(
      c,
      "select public.public_book($1, $2, $3, $4, $5, $6, null, null, $7) as r",
      [SLUG, corte, employee, at(time, extra.date), extra.name ?? "Cliente Online", phone, extra.consent ?? false],
    ),
  ).then((x) => x.r);
}

d("BARBER OS — reservas", () => {
  beforeAll(async () => {
    ({ db } = await createTestDatabase(DB));
    owner = await createUser(db, "owner@fino.test");
    barber = await createUser(db, "barbero@fino.test");
    stranger = await createUser(db, "nadie@x.test");
    tenant = (await as(db, owner, (c) => one<{ id: string }>(c, "select public.create_tenant('Corte Fino', $1) as id", [SLUG]))).id;
    const token = (await as(db, owner, (c) => one<{ t: string }>(c, "select public.create_invitation($1, 'barbero@fino.test', 'barber') as t", [tenant]))).t;
    await as(db, barber, (c) => c.query("select public.accept_invitation($1)", [token]));

    await as(db, owner, async (c) => {
      await c.query("update public.tenants set booking_settings = '{\"slot_step_min\": 30, \"min_notice_min\": 0}' where id = $1", [tenant]);
      e1 = (await one<{ id: string }>(c, "select id from public.employees where tenant_id = $1 and user_id = $2", [tenant, owner])).id;
      e2 = (await one<{ id: string }>(c, "insert into public.employees (tenant_id, user_id, display_name) values ($1, $2, 'Barbero Dos') returning id", [tenant, barber])).id;
      corte = (await one<{ id: string }>(c, "insert into public.services (tenant_id, name, duration_min, buffer_min, price) values ($1, 'Corte', 40, 10, 9000) returning id", [tenant])).id;
      barba = (await one<{ id: string }>(c, "insert into public.services (tenant_id, name, duration_min, price, deposit_amount) values ($1, 'Barba', 30, 6000, 2000) returning id", [tenant])).id;
      await c.query("insert into public.employee_services (tenant_id, employee_id, service_id) values ($1, $2, $3), ($1, $4, $3), ($1, $2, $5)", [tenant, e1, corte, e2, barba]);
      await c.query("insert into public.working_hours (tenant_id, employee_id, weekday, start_time, end_time) select $1, e, d, '10:00', '14:00' from unnest($2::uuid[]) e, generate_series(0, 6) d", [tenant, [e1, e2]]);
      await c.query("insert into public.breaks (tenant_id, employee_id, weekday, start_time, end_time) select $1, $2, d, '12:00', '13:00' from generate_series(0, 6) d", [tenant, e1]);
    });
  }, 60_000);

  afterAll(() => dropTestDatabase(db, DB));

  describe("página pública", () => {
    it("expone servicios y barberos, nunca datos de clientes", async () => {
      const page = await as(db, null, (c) => one<{ p: { tenant: { name: string }; services: { name: string; deposit_amount: number }[]; employees: { name: string; service_ids: string[] }[] } }>(c, "select public.public_booking_page($1) as p", [SLUG]));
      expect(page.p.tenant.name).toBe("Corte Fino");
      expect(page.p.services.map((s) => s.name).sort()).toEqual(["Barba", "Corte"]);
      expect(page.p.employees).toHaveLength(2);
      expect(JSON.stringify(page.p)).not.toMatch(/phone":"\+549110/);
      const none = await as(db, null, (c) => one<{ p: unknown }>(c, "select public.public_booking_page('no-existe') as p"));
      expect(none.p).toBeNull();
    });

    it("anon no puede leer tablas ni usar el motor interno", async () => {
      await expect(as(db, null, (c) => c.query("select * from public.appointments"))).rejects.toThrow(/permission denied/);
      await expect(as(db, null, (c) => c.query("select * from public.customer_stats"))).rejects.toThrow(/permission denied/);
      await expect(as(db, null, (c) => c.query("select * from public.compute_slots($1, $2, null, $3)", [tenant, corte, day]))).rejects.toThrow(/permission denied/);
      await expect(as(db, null, (c) => c.query("select public.staff_available_slots($1, $2, null, $3)", [tenant, corte, day]))).rejects.toThrow(/permission denied/);
    });
  });

  describe("disponibilidad", () => {
    it("respeta horario, duración y descansos", async () => {
      const s1 = await slots(e1);
      expect(s1.map((s) => s.time)).toEqual(["10:00", "10:30", "11:00", "13:00"]);
      const s2 = await slots(e2);
      expect(s2.map((s) => s.time)).toEqual(["10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00"]);
      const any = await slots(null);
      expect(any.find((s) => s.time === "10:00")!.employees.sort()).toEqual([e1, e2].sort());
    });

    it("solo ofrece barberos habilitados para el servicio", async () => {
      const s = await slots(null, barba);
      expect(s.every((x) => x.employees.length === 1 && x.employees[0] === e1)).toBe(true);
      expect(await slots(e2, barba)).toEqual([]);
    });

    it("no ofrece días pasados ni fuera de la ventana de reserva", async () => {
      expect(await slots(null, corte, addDays(todayIn(TZ), -1))).toEqual([]);
      expect(await slots(null, corte, addDays(todayIn(TZ), 31))).toEqual([]);
    });

    it("un cierre de la barbería elimina los horarios afectados", async () => {
      await as(db, owner, (c) => c.query("insert into public.time_off (tenant_id, kind, starts_at, ends_at, reason) values ($1, 'closure', $2, $3, 'Capacitación')", [tenant, at("13:00"), at("14:00")]));
      expect((await slots(e2)).map((s) => s.time)).not.toContain("13:00");
      await as(db, owner, (c) => c.query("delete from public.time_off where tenant_id = $1", [tenant]));
    });

    it("las vacaciones de un barbero solo lo afectan a él", async () => {
      await as(db, owner, (c) => c.query("insert into public.time_off (tenant_id, employee_id, kind, starts_at, ends_at) values ($1, $2, 'vacation', $3, $4)", [tenant, e2, at("00:00"), at("23:59")]));
      expect(await slots(e2)).toEqual([]);
      expect((await slots(e1)).length).toBe(4);
      await as(db, owner, (c) => c.query("delete from public.time_off where tenant_id = $1", [tenant]));
    });

    it("recepción y barbero no pueden crear bloqueos; un extraño no consulta disponibilidad interna", async () => {
      await expect(as(db, barber, (c) => c.query("insert into public.time_off (tenant_id, starts_at, ends_at) values ($1, $2, $3)", [tenant, at("10:00"), at("11:00")]))).rejects.toThrow(/row-level security/);
      await expect(as(db, stranger, (c) => c.query("select * from public.staff_available_slots($1, $2, null, $3)", [tenant, corte, day]))).rejects.toThrow(/forbidden/);
    });
  });

  describe("reserva pública", () => {
    let firstToken: string;

    it("reserva sin cuenta con 'cualquier barbero' y devuelve un token de gestión", async () => {
      const r = await book("+5491150000001", "10:00", null, { consent: true, name: "Ana Online" });
      expect(r.token).toMatch(/^[a-f0-9]{48}$/);
      expect(r.status).toBe("confirmed");
      firstToken = r.token;
      const stored = await count(db, "select count(*) as n from public.appointments where public_token_hash = extensions.digest($1, 'sha256') and source = 'online'", [r.token]);
      expect(stored).toBe(1);
      const c = await one<{ marketing_consent: boolean; consent_source: string }>(db, "select marketing_consent, consent_source from public.customers where phone = '+5491150000001'");
      expect(c).toEqual({ marketing_consent: true, consent_source: "booking_form" });
    });

    it("el mismo horario se asigna al otro barbero libre y luego se agota", async () => {
      const r2 = await book("+5491150000002", "10:00");
      const r1Employee = await one<{ employee_id: string }>(db, "select employee_id from public.appointments where public_token_hash = extensions.digest($1, 'sha256')", [firstToken]);
      const r2Employee = await one<{ employee_id: string }>(db, "select employee_id from public.appointments where public_token_hash = extensions.digest($1, 'sha256')", [r2.token]);
      expect(r1Employee.employee_id).not.toBe(r2Employee.employee_id);
      await expect(book("+5491150000003", "10:00")).rejects.toThrow(/slot_taken/);
    });

    it("aplica el buffer del servicio entre turnos", async () => {
      // Turno 10:00–10:40 + 10 min de buffer: 10:30 ya no está libre para nadie.
      expect((await slots(null)).map((s) => s.time)).not.toContain("10:30");
      expect((await slots(null)).map((s) => s.time)).toContain("11:00");
    });

    it("no permite reservar un horario que no ofrece el motor", async () => {
      await expect(book("+5491150000004", "10:15")).rejects.toThrow(/slot_taken/);
      await expect(book("+5491150000004", "12:00", e1)).rejects.toThrow(/slot_taken/); // descanso
    });

    it("valida los datos y rechaza duplicados", async () => {
      await expect(book("12345", "11:00")).rejects.toThrow(/invalid_phone/);
      await expect(book("+5491150000005", "11:00", null, { name: "x" })).rejects.toThrow(/invalid_name/);
      await book("+5491150000005", "11:00", e1);
      await expect(book("+5491150000005", "11:00", e2)).rejects.toThrow(/booking_duplicate/);
    });

    it("limita los turnos activos por teléfono", async () => {
      const o = { date: day2 };
      await book("+5491150000006", "10:00", e2, o);
      await book("+5491150000006", "11:00", e2, o);
      await book("+5491150000006", "12:00", e2, o);
      await expect(book("+5491150000006", "13:00", e2, o)).rejects.toThrow(/booking_limit_phone/);
    });

    it("limita el volumen de reservas online por barbería", async () => {
      const far = addDays(todayIn(TZ), 60);
      await db.query(
        `insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at, source)
         select $1, (select id from public.customers where tenant_id = $1 limit 1), $2, $3, ($4::date + g)::timestamp at time zone 'UTC', 'online'
         from generate_series(0, 29) g`,
        [tenant, e2, corte, far],
      );
      await expect(book("+5491150000099", "13:00", e1)).rejects.toThrow(/booking_rate_limited/);
      await db.query("delete from public.appointments where starts_at >= $1::date", [far]);
    });

    it("no borra un consentimiento previo si una reserva posterior no lo marca", async () => {
      await book("+5491150000001", "13:00", e1, { consent: false });
      const c = await one<{ marketing_consent: boolean }>(db, "select marketing_consent from public.customers where phone = '+5491150000001'");
      expect(c.marketing_consent).toBe(true);
    });

    it("con dos reservas simultáneas al mismo barbero, solo una gana", async () => {
      const { Client } = await import("pg");
      const u = new URL(ADMIN_URL!);
      u.pathname = `/${DB}`;
      const c1 = new Client({ connectionString: u.toString() });
      const c2 = new Client({ connectionString: u.toString() });
      await Promise.all([c1.connect(), c2.connect()]);
      const attempt = (c: Client, phone: string) =>
        as(c, null, async (cl) => {
          await cl.query("select public.public_book($1, $2, $3, $4, 'Concurrente', $5)", [SLUG, corte, e2, at("13:00"), phone]);
          await cl.query("select pg_sleep(0.2)");
        });
      try {
        const results = await Promise.allSettled([attempt(c1, "+5491150000010"), attempt(c2, "+5491150000011")]);
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      } finally {
        await Promise.all([c1.end(), c2.end()]);
      }
    });
  });

  describe("gestión por token", () => {
    let token: string;

    it("consulta el turno sin exponer el teléfono", async () => {
      token = (await book("+5491150000020", "11:00", e2, { date: day3 })).token;
      const r = await as(db, null, (c) => one<{ a: Record<string, unknown> }>(c, "select public.public_appointment($1) as a", [token]));
      expect(r.a.status).toBe("confirmed");
      expect(r.a.can_change).toBe(true);
      expect(JSON.stringify(r.a)).not.toContain("+549115");
      const bad = await as(db, null, (c) => one<{ a: unknown }>(c, "select public.public_appointment($1) as a", ["f".repeat(48)]));
      expect(bad.a).toBeNull();
    });

    it("reprograma solo a un horario libre", async () => {
      await book("+5491150000022", "13:00", e2, { date: day3 });
      await as(db, null, (c) => c.query("select public.public_reschedule($1, $2)", [token, at("10:00", day3)]));
      const after = await as(db, null, (c) => one<{ a: { starts_at: string } }>(c, "select public.public_appointment($1) as a", [token]));
      expect(hhmm(after.a.starts_at)).toBe("10:00");
      // El horario anterior queda libre y el ocupado por otro cliente no se puede tomar.
      expect((await slots(e2, corte, day3)).map((s) => s.time)).toContain("11:00");
      await expect(as(db, null, (c) => c.query("select public.public_reschedule($1, $2)", [token, at("13:00", day3)]))).rejects.toThrow(/slot_taken/);
      const ev = await count(db, "select count(*) as n from public.appointment_events where event = 'rescheduled'");
      expect(ev).toBeGreaterThan(0);
    });

    it("cancela, libera el horario y no permite volver a cancelar", async () => {
      await as(db, null, (c) => c.query("select public.public_cancel($1, 'No llego')", [token]));
      const r = await as(db, null, (c) => one<{ a: { status: string; can_change: boolean } }>(c, "select public.public_appointment($1) as a", [token]));
      expect(r.a).toMatchObject({ status: "cancelled", can_change: false });
      await expect(as(db, null, (c) => c.query("select public.public_cancel($1)", [token]))).rejects.toThrow(/appointment_not_changeable/);
    });

    it("respeta la anticipación mínima para cancelar", async () => {
      const t = (await book("+5491150000021", "12:00", e2, { date: day3 })).token;
      await db.query("update public.tenants set booking_settings = booking_settings || '{\"cancel_notice_min\": 10080}' where id = $1", [tenant]);
      try {
        await expect(as(db, null, (c) => c.query("select public.public_cancel($1)", [t]))).rejects.toThrow(/cancel_too_late/);
      } finally {
        await db.query("update public.tenants set booking_settings = booking_settings - 'cancel_notice_min' where id = $1", [tenant]);
      }
    });
  });

  describe("lista de espera, suspensión y CRM", () => {
    it("anon se anota en la lista de espera; solo el personal la ve", async () => {
      await as(db, null, (c) => c.query("select public.public_join_waitlist($1, $2, null, $3, 'Espera Uno', '+5491150000030')", [SLUG, corte, day]));
      expect(await as(db, owner, (c) => count(c, "select count(*) as n from public.waitlist_entries"))).toBe(1);
      expect(await as(db, barber, (c) => count(c, "select count(*) as n from public.waitlist_entries"))).toBe(0);
      await expect(as(db, null, (c) => c.query("select * from public.waitlist_entries"))).rejects.toThrow(/permission denied/);
    });

    it("una barbería suspendida no recibe reservas pero conserva sus datos", async () => {
      await db.query("update public.subscriptions set status = 'suspended' where tenant_id = $1", [tenant]);
      try {
        const p = await as(db, null, (c) => one<{ p: unknown }>(c, "select public.public_booking_page($1) as p", [SLUG]));
        expect(p.p).toBeNull();
        await expect(book("+5491150000040", "13:00", e1)).rejects.toThrow(/booking_unavailable/);
        expect(await count(db, "select count(*) as n from public.appointments where tenant_id = $1", [tenant])).toBeGreaterThan(0);
      } finally {
        await db.query("update public.subscriptions set status = 'trial' where tenant_id = $1", [tenant]);
      }
    });

    it("customer_stats calcula visitas, gasto y barbero habitual respetando RLS", async () => {
      const a = await one<{ id: string; customer_id: string; employee_id: string }>(db, "select id, customer_id, employee_id from public.appointments where public_token_hash = (select public_token_hash from public.appointments a join public.customers c on c.id = a.customer_id where c.phone = '+5491150000002' limit 1)");
      await as(db, owner, async (c) => {
        await c.query("update public.appointments set status = 'completed' where id = $1", [a.id]);
        await c.query("insert into public.payments (tenant_id, appointment_id, customer_id, employee_id, method, amount) values ($1, $2, $3, $4, 'cash', 9000)", [tenant, a.id, a.customer_id, a.employee_id]);
        const s = await one<{ visits: string; total_spent: string; usual_employee_id: string }>(c, "select visits, total_spent, usual_employee_id from public.customer_stats where id = $1", [a.customer_id]);
        expect(Number(s.visits)).toBe(1);
        expect(Number(s.total_spent)).toBe(9000);
        expect(s.usual_employee_id).toBe(a.employee_id);
      });
      // El barbero solo ve en las estadísticas a los clientes que atiende.
      const seen = await as(db, barber, (c) => c.query<{ id: string }>("select id from public.customer_stats"));
      const own = await as(db, barber, (c) => c.query<{ id: string }>("select distinct customer_id as id from public.appointments"));
      expect(seen.rows.map((r) => r.id).sort()).toEqual(own.rows.map((r) => r.id).sort());
      expect(await as(db, stranger, (c) => count(c, "select count(*) as n from public.customer_stats"))).toBe(0);
    });

    it("set_weekly_schedule reemplaza el horario de forma atómica y exige permiso", async () => {
      const before = await count(db, "select count(*) as n from public.working_hours where employee_id = $1", [e2]);
      // Un solapamiento hace fallar todo: no se pierde el horario anterior.
      await expect(
        as(db, owner, (c) =>
          c.query("select public.set_weekly_schedule($1, $2, '[]')", [e2, JSON.stringify([{ weekday: 1, start_time: "10:00", end_time: "14:00" }, { weekday: 1, start_time: "13:00", end_time: "18:00" }])]),
        ),
      ).rejects.toThrow();
      expect(await count(db, "select count(*) as n from public.working_hours where employee_id = $1", [e2])).toBe(before);
      await expect(as(db, barber, (c) => c.query("select public.set_weekly_schedule($1, '[]', '[]')", [e2]))).rejects.toThrow(/forbidden/);
      await as(db, owner, (c) =>
        c.query("select public.set_weekly_schedule($1, $2, $3)", [
          e2,
          JSON.stringify([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start_time: "10:00", end_time: "14:00" }))),
          JSON.stringify([{ weekday: 1, start_time: "12:00", end_time: "12:30", label: "Almuerzo" }]),
        ]),
      );
      expect(await count(db, "select count(*) as n from public.working_hours where employee_id = $1", [e2])).toBe(7);
      expect(await count(db, "select count(*) as n from public.breaks where employee_id = $1", [e2])).toBe(1);
    });

    it("set_employee_services sincroniza la lista y respeta el aislamiento", async () => {
      await as(db, owner, (c) => c.query("select public.set_employee_services($1, $2)", [e2, [corte, barba]]));
      expect(await count(db, "select count(*) as n from public.employee_services where employee_id = $1", [e2])).toBe(2);
      await as(db, owner, (c) => c.query("select public.set_employee_services($1, $2)", [e2, [corte]]));
      expect(await count(db, "select count(*) as n from public.employee_services where employee_id = $1", [e2])).toBe(1);
      await expect(as(db, stranger, (c) => c.query("select public.set_employee_services($1, $2)", [e2, [corte]]))).rejects.toThrow(/forbidden/);
    });

    it("charge_appointment registra cobro y propina, completa el turno y no cobra turnos ajenos", async () => {
      const a = (await book("+5491150000060", "10:00", e1, { date: addDays(todayIn(TZ), 4) })).appointment_id;
      await expect(as(db, stranger, (c) => c.query("select public.charge_appointment($1, 'cash', 9000)", [a]))).rejects.toThrow(/appointment_not_found/);
      await expect(as(db, owner, (c) => c.query("select public.charge_appointment($1, 'cash', 0)", [a]))).rejects.toThrow(/invalid_amount/);
      await as(db, owner, (c) => c.query("select public.charge_appointment($1, 'debit_card', 9000, 1500, 'ok')", [a]));
      const p = await db.query<{ kind: string; amount: string }>("select kind, amount from public.payments where appointment_id = $1 order by kind", [a]);
      expect(p.rows.map((r) => [r.kind, Number(r.amount)])).toEqual([["service", 9000], ["tip", 1500]]);
      expect((await one<{ status: string }>(db, "select status from public.appointments where id = $1", [a])).status).toBe("completed");
    });

    it("find_or_create_customer reutiliza por teléfono y exige permiso", async () => {
      const id1 = (await as(db, barber, (c) => one<{ id: string }>(c, "select public.find_or_create_customer($1, 'Walk In', '+5491150000050') as id", [tenant]))).id;
      const id2 = (await as(db, owner, (c) => one<{ id: string }>(c, "select public.find_or_create_customer($1, 'Otro Nombre', '+5491150000050') as id", [tenant]))).id;
      expect(id1).toBe(id2);
      await expect(as(db, stranger, (c) => c.query("select public.find_or_create_customer($1, 'X Y', '+5491150000051')", [tenant]))).rejects.toThrow(/forbidden/);
    });
  });
});
