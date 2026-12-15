import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "@/lib/csv";
import { BOOKING_DEFAULTS, appointmentCreateSchema, bookingSettingsSchema, publicBookingSchema, readBookingSettings, serviceSchema, timeOffSchema, weeklyScheduleSchema } from "@/lib/validation/booking";

describe("CSV seguro", () => {
  it("escapa separadores y neutraliza fórmulas", () => {
    expect(csvCell('Juan "El Rápido"')).toBe('"Juan ""El Rápido"""');
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("-1")).toBe("'-1");
    expect(csvCell("+5491123456789")).toBe("+5491123456789");
    expect(csvCell(null)).toBe("");
    expect(toCsv(["a", "b"], [[1, "x,y"]])).toBe('a,b\r\n1,"x,y"');
  });
});

describe("validación de reservas", () => {
  it("servicio: la seña no supera el precio", () => {
    expect(serviceSchema.safeParse({ name: "Corte", duration_min: "40", buffer_min: "10", price: "9000", deposit_amount: "2000", active: "on" }).success).toBe(true);
    const r = serviceSchema.safeParse({ name: "Corte", duration_min: "40", buffer_min: "0", price: "1000", deposit_amount: "2000" });
    expect(r.success).toBe(false);
    expect(serviceSchema.safeParse({ name: "Corte", duration_min: "2", buffer_min: "0", price: "1000" }).success).toBe(false);
  });

  it("horario semanal: el fin debe ser posterior al inicio", () => {
    expect(weeklyScheduleSchema.safeParse({ hours: [{ weekday: 1, start_time: "10:00", end_time: "20:00" }], breaks: [] }).success).toBe(true);
    expect(weeklyScheduleSchema.safeParse({ hours: [{ weekday: 1, start_time: "20:00", end_time: "10:00" }], breaks: [] }).success).toBe(false);
    expect(weeklyScheduleSchema.safeParse({ hours: [{ weekday: 7, start_time: "10:00", end_time: "12:00" }], breaks: [] }).success).toBe(false);
  });

  it("bloqueos: rango válido", () => {
    const base = { kind: "closure", from_date: "2026-12-24", to_date: "2026-12-25", employee_id: "" };
    expect(timeOffSchema.safeParse(base).success).toBe(true);
    expect(timeOffSchema.safeParse({ ...base, to_date: "2026-12-23" }).success).toBe(false);
  });

  it("ajustes: valores por defecto y límites", () => {
    expect(readBookingSettings(null)).toEqual(BOOKING_DEFAULTS);
    expect(readBookingSettings({ slot_step_min: 30, auto_confirm: false, junk: 1 })).toMatchObject({ slot_step_min: 30, auto_confirm: false, min_notice_min: 60 });
    expect(bookingSettingsSchema.safeParse({ slot_step_min: "7", min_notice_min: "0", max_days_ahead: "30", cancel_notice_min: "0", max_active_per_phone: "3", vip_min_visits: "10" }).success).toBe(false);
  });

  it("turno interno: requiere cliente existente o nombre + teléfono", () => {
    const base = { service_id: crypto.randomUUID(), employee_id: crypto.randomUUID(), date: "2026-12-20", time: "10:30" };
    expect(appointmentCreateSchema.safeParse(base).success).toBe(false);
    expect(appointmentCreateSchema.safeParse({ ...base, customer_id: crypto.randomUUID() }).success).toBe(true);
    const r = appointmentCreateSchema.safeParse({ ...base, customer_name: "Ana Pérez", customer_phone: "11 2345 6789" });
    expect(r.success && r.data.customer_phone).toBe("+5491123456789");
    expect(appointmentCreateSchema.safeParse({ ...base, customer_id: crypto.randomUUID(), time: "25:00" }).success).toBe(false);
  });

  it("reserva pública: exige aceptar la privacidad; el marketing es opcional", () => {
    const base = { service_id: crypto.randomUUID(), starts_at: "2026-12-20T13:00:00.000Z", name: "Ana Pérez", phone: "1123456789" };
    expect(publicBookingSchema.safeParse(base).success).toBe(false);
    const ok = publicBookingSchema.safeParse({ ...base, accept_privacy: "on" });
    expect(ok.success && ok.data.marketing_consent).toBe(false);
    expect(ok.success && ok.data.employee_id).toBeNull();
  });
});
