"use client";

import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTooltip, Legend } from "@/components/charts/chart-tooltip";
import { CHART_INK, SERIES } from "@/components/charts/palette";
import { formatMoney, formatMonth } from "@/lib/format";

interface Datum {
  month: string;
  actual?: number;
  forecast?: number;
  range?: [number, number];
}

/** History (solid) + estimate (dashed) with an 80% interval band. */
export function ForecastChart({
  history,
  points,
  currency,
  color = SERIES[1],
  height = 280,
  name,
}: {
  history: { month: string; value: number }[];
  points: { month: string; value: number; low: number; high: number }[];
  currency: string;
  color?: string;
  height?: number;
  name: string;
}) {
  const data: Datum[] = history.map((h) => ({ month: h.month, actual: h.value }));
  if (data.length > 0 && points.length > 0) {
    // connect the dashed line to the last observed point
    const last = data[data.length - 1];
    last.forecast = last.actual;
    last.range = [last.actual!, last.actual!];
  }
  for (const p of points) data.push({ month: p.month, forecast: p.value, range: [p.low, p.high] });
  const money = (v: number) => formatMoney(v, currency);

  return (
    <div className="space-y-3">
      <Legend
        items={[
          { name: `${name} real`, color },
          { name: "Estimación", color, dashed: true },
          { name: "Rango probable (80%)", color: `${color}40` },
        ]}
      />
      <div style={{ height }} role="img" aria-label={`Historial y estimación de ${name}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={CHART_INK.grid} />
            <XAxis dataKey="month" tickFormatter={formatMonth} tick={{ fill: CHART_INK.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis tickFormatter={(v) => formatMoney(v, currency, { compact: true })} tick={{ fill: CHART_INK.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={72} />
            <Tooltip
              cursor={{ stroke: "rgba(255,255,255,0.25)", strokeWidth: 1 }}
              content={({ active, payload, label }) => {
                const d = payload?.[0]?.payload as Datum | undefined;
                const rows = [];
                if (d?.actual !== undefined) rows.push({ name: "Real", value: money(d.actual), color });
                if (d?.forecast !== undefined && d.actual === undefined) {
                  rows.push({ name: "Estimado", value: money(d.forecast), color });
                  if (d.range) rows.push({ name: "Rango", value: `${money(d.range[0])} – ${money(d.range[1])}` });
                }
                return <ChartTooltip active={active} label={label ? formatMonth(String(label)) : undefined} rows={rows} />;
              }}
            />
            <Area dataKey="range" stroke="none" fill={color} fillOpacity={0.16} isAnimationActive={false} />
            <Line dataKey="actual" stroke={color} strokeWidth={2} dot={{ r: 3, fill: color, stroke: CHART_INK.surface, strokeWidth: 2 }} connectNulls={false} />
            <Line dataKey="forecast" stroke={color} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 4, fill: CHART_INK.surface, stroke: color, strokeWidth: 2 }} connectNulls={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
