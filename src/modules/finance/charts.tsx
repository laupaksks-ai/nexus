"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney } from "@/lib/format";

/**
 * Colores de serie validados para el fondo oscuro de las tarjetas (paleta
 * categórica, orden fijo): CVD ΔE 27,5 y contraste ≥ 3:1. No usan el rojo de
 * la marca para no confundirse con alertas.
 */
export const SERIES = { revenue: "#338ced", profit: "#e76624" } as const;

export interface TrendPoint {
  bucket: string;
  label: string;
  revenue: number;
  profit: number;
}

const compact = new Intl.NumberFormat("es-AR", { notation: "compact", maximumFractionDigits: 1 });

/** Facturación y ganancia estimada por período (mismo eje: ambas en pesos). */
export function TrendChart({ data }: { data: TrendPoint[] }) {
  return (
    <div className="grid gap-3">
      <ul className="flex flex-wrap gap-4 text-xs text-muted-foreground" aria-label="Referencias">
        <LegendItem color={SERIES.revenue} label="Facturación" />
        <LegendItem color={SERIES.profit} label="Ganancia estimada" />
      </ul>
      <div className="nx-chart-reveal h-64 w-full" role="img" aria-label="Gráfico de facturación y ganancia estimada por período. La tabla debajo tiene los mismos datos.">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeOpacity={0.6} vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} minTickGap={16} />
            <YAxis tickLine={false} axisLine={false} width={56} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} tickFormatter={(v: number) => `${v < 0 ? "−" : ""}$${compact.format(Math.abs(v))}`} />
            <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeOpacity={0.5} />
            <Tooltip
              cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
                    <p className="mb-1 font-medium text-foreground">{label}</p>
                    {payload.map((p) => (
                      <p key={String(p.dataKey)} className="flex items-center gap-2 text-muted-foreground">
                        <span className="size-2 rounded-full" style={{ background: p.color }} />
                        {p.dataKey === "revenue" ? "Facturación" : "Ganancia"}
                        <span className="ml-auto pl-3 font-medium text-foreground tabular">{formatMoney(Number(p.value))}</span>
                      </p>
                    ))}
                  </div>
                ) : null
              }
            />
            <Line type="linear" dataKey="revenue" stroke={SERIES.revenue} strokeWidth={2} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)" }} isAnimationActive={false} />
            <Line type="linear" dataKey="profit" stroke={SERIES.profit} strokeWidth={2} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)" }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <span className="h-0.5 w-4 rounded-full" style={{ background: color }} />
      {label}
    </li>
  );
}
