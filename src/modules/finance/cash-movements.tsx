import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, formatMoney } from "@/lib/format";
import type { Database } from "@/types/database";

export type CashMovement = Database["public"]["Functions"]["cash_register_movements"]["Returns"][number];

/** Cobros y egresos en efectivo de una caja. */
export function CashMovements({ rows, timeZone }: { rows: CashMovement[]; timeZone: string }) {
  if (rows.length === 0) return <p className="py-4 text-sm text-muted-foreground">Todavía no hay movimientos en efectivo en esta caja.</p>;
  return (
    <ul className="divide-y divide-border text-sm">
      {rows.map((m) => {
        const income = m.kind === "income";
        const Icon = income ? ArrowDownLeft : ArrowUpRight;
        const href = m.repair_order_id ? `/repairs/${m.repair_order_id}` : m.sale_id ? `/finance/sales/${m.sale_id}` : null;
        return (
          <li key={`${m.kind}-${m.id}`} className={`flex items-center gap-3 py-2.5 ${m.voided_at ? "opacity-60" : ""}`}>
            <span className={`flex size-8 shrink-0 items-center justify-center rounded-full ${income ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}>
              <Icon className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className={`truncate ${m.voided_at ? "line-through" : ""}`}>
                {m.description}
                {href ? (
                  <>
                    {" · "}
                    <Link href={href} className="text-brand underline-offset-4 hover:underline">
                      {m.order_number ?? m.sale_number}
                    </Link>
                  </>
                ) : null}
              </p>
              <p className="text-xs text-muted-foreground">{formatDateTime(m.occurred_at, timeZone)}</p>
            </div>
            {m.voided_at ? <Badge variant="outline">Anulado</Badge> : null}
            <span className={`font-medium tabular ${income ? "" : "text-destructive"}`}>
              {income ? "+" : "−"}
              {formatMoney(m.amount)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Totales de efectivo (sin anulados) para mostrar junto al esperado que calcula la base. */
export function cashTotals(rows: CashMovement[]) {
  let income = 0;
  let expense = 0;
  for (const m of rows) {
    if (m.voided_at) continue;
    if (m.kind === "income") income += Number(m.amount ?? 0);
    else expense += Number(m.amount ?? 0);
  }
  return { income, expense };
}
