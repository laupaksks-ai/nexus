"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTooltip, Legend } from "@/components/charts/chart-tooltip";
import { CHART_INK, SERIES } from "@/components/charts/palette";

export interface ActivityDatum {
  /** Lunes de la semana, YYYY-MM-DD */
  week: string;
  inspections: number;
  incidents: number;
}

const weekLabel = (w: string) => new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short" }).format(new Date(`${w}T12:00:00`));

/** Inspecciones y casos nuevos por semana (un solo eje: ambos son conteos). */
export function ActivityChart({ data, height = 260 }: { data: ActivityDatum[]; height?: number }) {
  const last = data.at(-1);
  return (
    <div className="space-y-3">
      <Legend
        items={[
          { name: "Inspecciones", color: SERIES[1] },
          { name: "Casos nuevos", color: SERIES[2] },
        ]}
      />
      <div style={{ height }} className="vg-chart-reveal" role="img" aria-label="Inspecciones realizadas y casos nuevos por semana, últimas 12 semanas">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 12, right: 28, left: -12, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={CHART_INK.grid} />
            <XAxis dataKey="week" tickFormatter={weekLabel} tick={{ fill: CHART_INK.axis, fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={16} />
            <YAxis allowDecimals={false} tick={{ fill: CHART_INK.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={40} />
            <Tooltip
              cursor={{ stroke: "rgba(255,255,255,0.18)", strokeWidth: 1 }}
              content={({ active, payload, label }) => {
                const d = payload?.[0]?.payload as ActivityDatum | undefined;
                return (
                  <ChartTooltip
                    active={active}
                    label={label ? `Semana del ${weekLabel(String(label))}` : undefined}
                    rows={
                      d
                        ? [
                            { name: "Inspecciones", value: String(d.inspections), color: SERIES[1] },
                            { name: "Casos nuevos", value: String(d.incidents), color: SERIES[2] },
                          ]
                        : []
                    }
                  />
                );
              }}
            />
            <Line
              dataKey="inspections"
              name="Inspecciones"
              stroke={SERIES[1]}
              strokeWidth={2}
              type="monotone"
              dot={false}
              isAnimationActive={false}
              activeDot={{ r: 5, strokeWidth: 2, stroke: CHART_INK.surface }}
            />
            <Line
              dataKey="incidents"
              name="Casos nuevos"
              stroke={SERIES[2]}
              strokeWidth={2}
              type="monotone"
              dot={false}
              isAnimationActive={false}
              activeDot={{ r: 5, strokeWidth: 2, stroke: CHART_INK.surface }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {last ? (
        <p className="text-xs text-muted-foreground">
          Esta semana: <span className="text-foreground tabular">{last.inspections}</span> inspecciones ·{" "}
          <span className="text-foreground tabular">{last.incidents}</span> casos nuevos
        </p>
      ) : null}
    </div>
  );
}
