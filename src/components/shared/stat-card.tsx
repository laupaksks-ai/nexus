import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from "lucide-react";
import { formatPercent } from "@/lib/format";
import { Card } from "@/components/ui/card";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { CountUp } from "@/components/motion/count-up";

export function StatCard({
  label,
  value,
  hint,
  href,
  tone = "default",
  icon: Icon,
  className,
  accent = false,
  change,
  changeLabel = "vs. período anterior",
}: {
  label: string;
  value: string;
  hint?: string;
  href?: string;
  tone?: "default" | "warning" | "danger" | "success";
  icon?: LucideIcon;
  className?: string;
  accent?: boolean;
  /** Variación porcentual contra el período anterior (null = sin base para comparar). */
  change?: number | null;
  changeLabel?: string;
}) {
  const card = (
    <Card className={cn("group relative gap-3 overflow-hidden px-5 py-4 transition-colors hover:border-primary/30", accent && "glow-primary", className)}>
      {accent ? <div className="pointer-events-none absolute -right-10 -top-10 size-32 rounded-full bg-primary/20 blur-3xl" /> : null}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        {Icon ? <Icon className="size-4 text-muted-foreground transition-colors group-hover:text-primary" /> : null}
      </div>
      <p
        className={cn(
          "truncate text-2xl font-semibold tracking-tight tabular",
          tone === "warning" && "text-warning",
          tone === "danger" && "text-destructive",
          tone === "success" && "text-primary",
        )}
      >
        <CountUp value={value} />
      </p>
      <div className="flex min-h-5 items-center gap-2 text-xs text-muted-foreground">
        {change !== undefined ? <ChangeChip value={change} label={changeLabel} /> : null}
        {hint ? <span className="truncate">{hint}</span> : null}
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

function ChangeChip({ value, label }: { value: number | null; label: string }) {
  if (value === null) return <span title={label}>sin comparación</span>;
  const up = value > 0.05;
  const down = value < -0.05;
  const Icon = up ? ArrowUpRight : down ? ArrowDownRight : Minus;
  return (
    <span
      title={label}
      className={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 font-medium tabular",
        up && "bg-success/12 text-success",
        down && "bg-destructive/12 text-destructive",
        !up && !down && "bg-secondary",
      )}
    >
      <Icon className="size-3" aria-hidden />
      {formatPercent(Math.abs(value))}
      <span className="sr-only">{up ? "más" : down ? "menos" : "igual"} {label}</span>
    </span>
  );
}
