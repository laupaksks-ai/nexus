import { cn } from "@/lib/utils";
import { initials } from "@/lib/format";

function Avatar({ name, className }: { name: string | null | undefined; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-8 shrink-0 select-none items-center justify-center rounded-full bg-gradient-to-br from-zinc-200 to-zinc-500 text-xs font-semibold text-zinc-900 ring-1 ring-white/10",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

export { Avatar };
