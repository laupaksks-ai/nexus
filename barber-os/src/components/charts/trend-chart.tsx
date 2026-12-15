"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney, formatNumber } from "@/lib/format";

export interface TrendPoint {
  date: string;
  value: number;
}

const short = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", timeZone: "UTC" });

export default function TrendChart({ data, kind, currency = "ARS" }: { data: TrendPoint[]; kind: "money" | "count"; currency?: string }) {
  const fmt = (v: number) => (kind === "money" ? formatMoney(v, currency) : formatNumber(v));
  const compact = (v: number) =>
    kind === "money" ? new Intl.NumberFormat("es-AR", { notation: "compact", maximumFractionDigits: 1 }).format(v) : formatNumber(v);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
        <XAxis
          dataKey="date"
          tickLine={false}
          axisLine={false}
          minTickGap={24}
          tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          tickFormatter={(d: string) => short.format(new Date(`${d}T12:00:00Z`))}
        />
        <YAxis width={44} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} tickFormatter={compact} allowDecimals={false} />
        <Tooltip
          cursor={{ stroke: "var(--silver)", strokeOpacity: 0.3 }}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <div className="rounded-lg border border-border bg-popover/95 px-3 py-2 text-xs shadow-xl backdrop-blur">
                <p className="text-muted-foreground">{short.format(new Date(`${label}T12:00:00Z`))}</p>
                <p className="mt-0.5 font-medium tabular">{fmt(Number(payload[0]!.value))}</p>
              </div>
            ) : null
          }
        />
        <Area type="monotone" dataKey="value" stroke="var(--chart-1)" strokeWidth={2} fill="url(#trend-fill)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}
