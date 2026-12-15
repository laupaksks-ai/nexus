import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface Delta {
  /** Variación relativa (0.12 = +12 %). null cuando no hay base de comparación. */
  ratio: number | null;
  /** true cuando subir es malo (cancelaciones, ausencias). */
  inverse?: boolean;
}

export function DeltaBadge({ delta, label = "vs. período anterior" }: { delta: Delta; label?: string }) {
  if (delta.ratio === null) return <span className="text-muted-foreground">Sin datos previos</span>;
  const pct = Math.round(delta.ratio * 1000) / 10;
  const flat = Math.abs(pct) < 0.5;
  const good = flat ? null : (pct > 0) !== Boolean(delta.inverse);
  const Icon = flat ? Minus : pct > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex min-w-0 items-center gap-1" title={label}>
      <span className={cn("inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap font-medium tabular", good === true && "text-success", good === false && "text-destructive", good === null && "text-muted-foreground")}>
        <Icon className="size-3.5" />
        {flat ? "0 %" : `${pct > 0 ? "+" : ""}${pct.toLocaleString("es-AR")} %`}
      </span>
      <span className="truncate text-muted-foreground">{label}</span>
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  delta,
  href,
  icon: Icon,
  className,
  featured = false,
}: {
  label: string;
  value: string;
  hint?: string;
  delta?: Delta;
  href?: string;
  icon?: LucideIcon;
  className?: string;
  featured?: boolean;
}) {
  const card = (
    <Card className={cn("group relative gap-2.5 overflow-hidden px-5 py-4 transition-colors hover:border-silver/30", featured && "ring-silver", className)}>
      {featured ? <div className="pointer-events-none absolute -right-12 -top-12 size-36 rounded-full bg-white/10 blur-3xl" /> : null}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        {Icon ? <Icon className="size-4 text-muted-foreground transition-colors group-hover:text-silver" /> : null}
      </div>
      <p className={cn("truncate font-semibold tracking-tight tabular", featured ? "text-3xl text-silver-gradient" : "text-2xl")}>{value}</p>
      <div className="flex min-h-5 items-center gap-2 text-xs">
        {delta ? <DeltaBadge delta={delta} /> : hint ? <span className="truncate text-muted-foreground">{hint}</span> : null}
      </div>
    </Card>
  );
  if (!href) return card;
  return (
    <Link href={href} className="pressable block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {card}
    </Link>
  );
}
