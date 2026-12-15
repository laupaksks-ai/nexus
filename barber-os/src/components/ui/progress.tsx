import { cn } from "@/lib/utils";

/** Simple, accessible progress bar (value 0-100). */
function Progress({ value, className, indicatorClassName }: { value: number; className?: string; indicatorClassName?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)} className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}>
      <div className={cn("h-full rounded-full bg-gradient-to-r from-zinc-500 to-white transition-[width] duration-500", indicatorClassName)} style={{ width: `${v}%` }} />
    </div>
  );
}

export { Progress };
