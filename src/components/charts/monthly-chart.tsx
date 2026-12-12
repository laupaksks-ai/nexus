"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTooltip, Legend } from "@/components/charts/chart-tooltip";
import { CHART_INK, SERIES } from "@/components/charts/palette";

export interface MonthlyDatum {
  month: string;
  inspections: number;
  incidents: number;
  severe: number;
}

const monthLabel = (m: string) => new Intl.DateTimeFormat("es-AR", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${m}T12:00:00Z`));
const SERIES_DEF = [
  { key: "inspections", name: "Inspecciones", color: SERIES[1] },
  { key: "incidents", name: "Casos", color: SERIES[2] },
  { key: "severe", name: "Casos graves o críticos", color: SERIES[3] },
] as const;

/** Tendencia mensual de inspecciones y casos (conteos, un solo eje). */
export function MonthlyChart({ data, height = 280 }: { data: MonthlyDatum[]; height?: number }) {
  return (
    <div className="space-y-3">
      <Legend items={SERIES_DEF.map((s) => ({ name: s.name, color: s.color }))} />
      <div style={{ height }} className="vg-chart-reveal" role="img" aria-label="Inspecciones, casos y casos graves por mes en el período seleccionado">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 12, right: 28, left: -12, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={CHART_INK.grid} />
            <XAxis dataKey="month" tickFormatter={monthLabel} tick={{ fill: CHART_INK.axis, fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={12} />
            <YAxis allowDecimals={false} tick={{ fill: CHART_INK.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={40} />
            <Tooltip
              cursor={{ stroke: "rgba(255,255,255,0.18)", strokeWidth: 1 }}
              content={({ active, payload, label }) => {
                const d = payload?.[0]?.payload as MonthlyDatum | undefined;
                return <ChartTooltip active={active} label={label ? monthLabel(String(label)) : undefined} rows={d ? SERIES_DEF.map((s) => ({ name: s.name, value: String(d[s.key]), color: s.color })) : []} />;
              }}
            />
            {SERIES_DEF.map((s) => (
              <Line
                key={s.key}
                dataKey={s.key}
                name={s.name}
                stroke={s.color}
                strokeWidth={2}
                type="monotone"
                dot={data.length <= 6 ? { r: 4, strokeWidth: 2, stroke: CHART_INK.surface, fill: s.color } : false}
                activeDot={{ r: 5, strokeWidth: 2, stroke: CHART_INK.surface }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
