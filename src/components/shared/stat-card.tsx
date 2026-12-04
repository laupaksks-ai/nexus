import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { DeltaBadge } from "@/components/shared/delta-badge";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  delta,
  inverse,
  hint,
  icon: Icon,
  className,
  accent = false,
}: {
  label: string;
  value: string;
  delta?: number | null;
  inverse?: boolean;
  hint?: string;
  icon?: LucideIcon;
  className?: string;
  accent?: boolean;
}) {
  return (
    <Card className={cn("group relative gap-3 overflow-hidden px-5 py-4 transition-colors hover:border-primary/30", accent && "glow-primary", className)}>
      {accent ? <div className="pointer-events-none absolute -right-10 -top-10 size-32 rounded-full bg-primary/20 blur-3xl" /> : null}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        {Icon ? <Icon className="size-4 text-muted-foreground transition-colors group-hover:text-primary" /> : null}
      </div>
      <p className="truncate text-2xl font-semibold tracking-tight tabular">{value}</p>
      <div className="flex min-h-5 items-center gap-2 text-xs text-muted-foreground">
        {delta !== undefined ? <DeltaBadge value={delta} inverse={inverse} /> : null}
        {hint ? <span className="truncate">{hint}</span> : null}
      </div>
    </Card>
  );
}
