import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Shows a relative change. `inverse` = lower is better (e.g. expenses). */
export function DeltaBadge({ value, inverse = false, className }: { value: number | null; inverse?: boolean; className?: string }) {
  if (value === null) {
    return <span className={cn("inline-flex items-center gap-0.5 text-xs text-muted-foreground", className)}>sin base</span>;
  }
  const flat = Math.abs(value) < 0.005;
  const good = flat ? null : inverse ? value < 0 : value > 0;
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-medium tabular",
        good === null && "bg-muted text-muted-foreground",
        good === true && "bg-success/12 text-success",
        good === false && "bg-destructive/12 text-destructive",
        className,
      )}
    >
      <Icon className="size-3" />
      {formatPercent(Math.abs(value))}
    </span>
  );
}
