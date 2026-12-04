"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { MessageSquare, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { deleteConversationAction } from "@/modules/ai/actions";
import { cn } from "@/lib/utils";

export function ConversationList({ items, activeId }: { items: { id: string; title: string; updated_at: string }[]; activeId: string | null }) {
  const router = useRouter();
  return (
    <div className="flex h-full flex-col gap-3">
      <Button asChild className="w-full">
        <Link href="/ai">
          <Plus /> Nueva conversación
        </Link>
      </Button>
      <p className="px-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Historial</p>
      {items.length === 0 ? <p className="px-1 text-sm text-muted-foreground">Tus conversaciones aparecerán acá.</p> : null}
      <ul className="-mx-1 grid gap-0.5 overflow-y-auto px-1 scrollbar-thin">
        {items.map((c) => (
          <li key={c.id} className="group relative">
            <Link
              href={`/ai?c=${c.id}`}
              className={cn(
                "flex items-center gap-2 rounded-lg py-2 pl-2.5 pr-9 text-sm text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground",
                c.id === activeId && "bg-accent text-foreground",
              )}
            >
              <MessageSquare className="size-3.5 shrink-0" />
              <span className="truncate">{c.title}</span>
            </Link>
            <ConfirmAction
              title="¿Eliminar conversación?"
              description="Se borrará el historial de esta conversación."
              confirmLabel="Eliminar"
              action={() => deleteConversationAction(c.id)}
              onDone={() => c.id === activeId && router.replace("/ai")}
              trigger={
                <button
                  type="button"
                  aria-label="Eliminar conversación"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-md p-1 text-muted-foreground opacity-0 transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <Trash2 className="size-3.5" />
                </button>
              }
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
