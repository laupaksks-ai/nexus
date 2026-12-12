"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

export interface TabNavItem {
  key: string;
  href: string;
  label: string;
  count?: number;
}

/**
 * Pestañas con subrayado que se desliza hasta la pestaña tocada
 * (responde al instante, sin esperar a que cargue el contenido).
 */
export function TabNav({ items, active, label }: { items: TabNavItem[]; active: string; label: string }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const location = `${pathname}?${search}`;
  const [pending, setPending] = useState<{ key: string; from: string } | null>(null);
  const current = pending && pending.from === location ? pending.key : active;

  const listRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  useLayoutEffect(() => {
    const list = listRef.current;
    const bar = barRef.current;
    if (!list || !bar) return;
    const place = () => {
      const el = list.querySelector<HTMLElement>(`[data-tab="${CSS.escape(current)}"]`);
      if (!el) return;
      bar.style.transition = placed.current ? "transform 320ms cubic-bezier(0.23,1,0.32,1), width 320ms cubic-bezier(0.23,1,0.32,1)" : "none";
      bar.style.width = `${el.offsetWidth - 16}px`;
      bar.style.transform = `translateX(${el.offsetLeft + 8}px)`;
      placed.current = true;
      el.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
    };
    place();
    const ro = new ResizeObserver(() => {
      placed.current = false;
      place();
    });
    ro.observe(list);
    return () => ro.disconnect();
  }, [current]);

  return (
    <nav ref={listRef} aria-label={label} className="relative -mx-1 mb-5 flex gap-1 overflow-x-auto border-b border-border px-1 scrollbar-thin">
      {items.map((t) => {
        const isActive = t.key === current;
        return (
          <Link
            key={t.key}
            data-tab={t.key}
            href={t.href}
            scroll={false}
            aria-current={t.key === active ? "page" : undefined}
            onClick={() => {
              if (t.key !== active) setPending({ key: t.key, from: location });
            }}
            className={cn(
              "flex shrink-0 items-center gap-1.5 px-3 pb-3 pt-1 text-sm text-muted-foreground transition-colors duration-200 hover:text-foreground active:opacity-70",
              isActive && "text-foreground",
            )}
          >
            {t.label}
            {t.count ? <span className="rounded-full bg-muted px-1.5 text-[10px] tabular text-muted-foreground">{t.count}</span> : null}
          </Link>
        );
      })}
      <span ref={barRef} aria-hidden className="pointer-events-none absolute bottom-0 left-0 h-0.5 rounded-full bg-primary shadow-[0_0_10px_var(--primary)]" />
    </nav>
  );
}
