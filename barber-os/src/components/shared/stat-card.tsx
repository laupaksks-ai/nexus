import type { LucideIcon } from "lucide-react";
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
}: {
  label: string;
  value: string;
  hint?: string;
  href?: string;
  tone?: "default" | "warning" | "danger" | "success";
  icon?: LucideIcon;
  className?: string;
  accent?: boolean;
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
