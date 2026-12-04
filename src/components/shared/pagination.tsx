import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function Pagination({ page, pageSize, total, basePath, params }: { page: number; pageSize: number; total: number; basePath: string; params: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
    sp.set("page", String(p));
    return `${basePath}?${sp.toString()}`;
  };
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className="flex items-center justify-between gap-3 px-5 text-sm text-muted-foreground">
      <span className="tabular">
        {from}–{to} de {total}
      </span>
      <div className="flex gap-1">
        {page > 1 ? (
          <Button asChild variant="outline" size="icon-sm" aria-label="Página anterior">
            <Link href={href(page - 1)}>
              <ChevronLeft />
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="icon-sm" disabled aria-label="Página anterior">
            <ChevronLeft />
          </Button>
        )}
        {page < pages ? (
          <Button asChild variant="outline" size="icon-sm" aria-label="Página siguiente">
            <Link href={href(page + 1)}>
              <ChevronRight />
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="icon-sm" disabled aria-label="Página siguiente">
            <ChevronRight />
          </Button>
        )}
      </div>
    </div>
  );
}
