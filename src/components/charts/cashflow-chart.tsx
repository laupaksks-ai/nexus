"use client";

import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTooltip, Legend } from "@/components/charts/chart-tooltip";
import { CHART_INK, SERIES } from "@/components/charts/palette";
import { formatMoney, formatMonth } from "@/lib/format";

export interface CashflowDatum {
  month: string;
  income: number;
  expenses: number;
  net: number;
}

/** Monthly income vs expenses (bars) with net result (line), one shared axis. */
export function CashflowChart({ data, currency, height = 300 }: { data: CashflowDatum[]; currency: string; height?: number }) {
  const money = (v: number) => formatMoney(v, currency);
  return (
    <div className="space-y-3">
      <Legend
        items={[
          { name: "Ingresos", color: SERIES[1] },
          { name: "Egresos", color: SERIES[2] },
          { name: "Resultado neto", color: SERIES[3] },
        ]}
      />
      <div style={{ height }} role="img" aria-label="Gráfico de ingresos, egresos y resultado neto por mes">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke={CHART_INK.grid} />
            <XAxis dataKey="month" tickFormatter={formatMonth} tick={{ fill: CHART_INK.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis
              tickFormatter={(v) => formatMoney(v, currency, { compact: true })}
              tick={{ fill: CHART_INK.axis, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={72}
            />
            <Tooltip
              cursor={{ fill: "rgba(255,255,255,0.04)" }}
              content={({ active, payload, label }) => {
                const d = payload?.[0]?.payload as CashflowDatum | undefined;
                return (
                  <ChartTooltip
                    active={active}
                    label={label ? formatMonth(String(label)) : undefined}
                    rows={
                      d
                        ? [
                            { name: "Ingresos", value: money(d.income), color: SERIES[1] },
                            { name: "Egresos", value: money(d.expenses), color: SERIES[2] },
                            { name: "Resultado neto", value: money(d.net), color: SERIES[3] },
                          ]
                        : []
                    }
                  />
                );
              }}
            />
            <Bar dataKey="income" name="Ingresos" fill={SERIES[1]} radius={[4, 4, 0, 0]} maxBarSize={28} />
            <Bar dataKey="expenses" name="Egresos" fill={SERIES[2]} radius={[4, 4, 0, 0]} maxBarSize={28} />
            <Line dataKey="net" name="Resultado neto" stroke={SERIES[3]} strokeWidth={2} dot={{ r: 3, strokeWidth: 2, stroke: CHART_INK.surface, fill: SERIES[3] }} activeDot={{ r: 5 }} type="monotone" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
