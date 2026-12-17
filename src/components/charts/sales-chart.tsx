"use client";

import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTooltip, Legend } from "@/components/charts/chart-tooltip";
import { SERIES } from "@/components/charts/palette";
import { formatDayShort, formatMoney, formatMoneyShort } from "@/lib/format";

const PROFIT = "var(--primary)";

/** Ventas por día (barras) y ganancia bruta (línea verde). */
export function SalesChart({ data, height = 260 }: { data: { date: string; total: number; profit: number; count: number }[]; height?: number }) {
  const many = data.length > 16;
  return (
    <div className="grid gap-3">
      <Legend
        items={[
          { name: "Ventas", color: SERIES[1] },
          { name: "Ganancia bruta", color: "var(--primary)" },
        ]}
      />
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
            <XAxis
              dataKey="date"
              tickFormatter={(d: string) => (many ? d.slice(8, 10) : formatDayShort(d))}
              tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              minTickGap={8}
            />
            <YAxis tickFormatter={(v: number) => formatMoneyShort(v)} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} width={64} />
            <Tooltip
              cursor={{ fill: "var(--accent)", opacity: 0.4 }}
              content={({ active, payload, label }) => {
                const row = payload?.[0]?.payload as { total: number; profit: number; count: number } | undefined;
                return (
                  <ChartTooltip
                    active={active}
                    label={label ? formatDayShort(String(label)) : undefined}
                    rows={
                      row
                        ? [
                            { name: "Ventas", value: formatMoney(row.total), color: SERIES[1] },
                            { name: "Ganancia bruta", value: formatMoney(row.profit), color: PROFIT },
                            { name: "Operaciones", value: String(row.count) },
                          ]
                        : []
                    }
                  />
                );
              }}
            />
            <Bar dataKey="total" fill={SERIES[1]} radius={[4, 4, 0, 0]} maxBarSize={36} />
            <Line dataKey="profit" stroke={PROFIT} strokeWidth={2} dot={!many} type="monotone" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** Ventas por franja horaria (0–23 h), en la zona del comercio. */
export function HourlyChart({ data, height = 200 }: { data: { hour: number; total: number; count: number }[]; height?: number }) {
  const byHour = new Map(data.map((d) => [d.hour, d]));
  const first = Math.min(7, ...data.map((d) => d.hour));
  const last = Math.max(22, ...data.map((d) => d.hour));
  const rows = Array.from({ length: last - first + 1 }, (_, i) => {
    const h = first + i;
    return { hour: h, total: byHour.get(h)?.total ?? 0, count: byHour.get(h)?.count ?? 0 };
  });
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
          <XAxis dataKey="hour" tickFormatter={(h: number) => `${h} h`} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={(v: number) => formatMoneyShort(v)} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} width={64} />
          <Tooltip
            cursor={{ fill: "var(--accent)", opacity: 0.4 }}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as { hour: number; total: number; count: number } | undefined;
              return (
                <ChartTooltip
                  active={active}
                  label={row ? `${row.hour}:00 a ${row.hour}:59 h` : undefined}
                  rows={row ? [{ name: "Ventas", value: formatMoney(row.total), color: SERIES[1] }, { name: "Operaciones", value: String(row.count) }] : []}
                />
              );
            }}
          />
          <Bar dataKey="total" fill={SERIES[1]} radius={[4, 4, 0, 0]} maxBarSize={28} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

const WEEKDAYS = ["", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const WEEKDAYS_LONG = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

/** Ventas por día de la semana (1 = lunes … 7 = domingo). */
export function WeekdayChart({ data, height = 200 }: { data: { dow: number; total: number; count: number }[]; height?: number }) {
  const byDow = new Map(data.map((d) => [d.dow, d]));
  const rows = Array.from({ length: 7 }, (_, i) => ({ dow: i + 1, total: byDow.get(i + 1)?.total ?? 0, count: byDow.get(i + 1)?.count ?? 0 }));
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
          <XAxis dataKey="dow" tickFormatter={(d: number) => WEEKDAYS[d]} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={(v: number) => formatMoneyShort(v)} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} width={64} />
          <Tooltip
            cursor={{ fill: "var(--accent)", opacity: 0.4 }}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as { dow: number; total: number; count: number } | undefined;
              return (
                <ChartTooltip
                  active={active}
                  label={row ? WEEKDAYS_LONG[row.dow] : undefined}
                  rows={row ? [{ name: "Ventas", value: formatMoney(row.total), color: SERIES[1] }, { name: "Operaciones", value: String(row.count) }] : []}
                />
              );
            }}
          />
          <Bar dataKey="total" fill={SERIES[1]} radius={[4, 4, 0, 0]} maxBarSize={36} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
