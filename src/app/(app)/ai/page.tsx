import type { Metadata } from "next";
import type { UIMessage } from "ai";
import { randomUUID } from "node:crypto";
import { Settings2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { requireOrg } from "@/lib/auth/session";
import { ChatPanel } from "@/modules/ai/chat-panel";
import { ConversationList } from "@/modules/ai/conversation-list";
import { aiStatus } from "@/server/ai/model";

export const metadata: Metadata = { title: "NEXUS AI" };

export default async function AIPage({ searchParams }: PageProps<"/ai">) {
  const ctx = await requireOrg("ai:use");
  const sp = await searchParams;
  const requested = typeof sp.c === "string" && /^[0-9a-f-]{36}$/i.test(sp.c) ? sp.c : null;
  const prefill = typeof sp.q === "string" ? sp.q.slice(0, 500) : undefined;
  const status = aiStatus();

  const { data: conversations } = await ctx.supabase
    .from("ai_conversations")
    .select("id, title, updated_at")
    .eq("org_id", ctx.org.id)
    .eq("user_id", ctx.user.id)
    .order("updated_at", { ascending: false })
    .limit(40);

  let initial: UIMessage[] = [];
  let activeId: string | null = null;
  if (requested && conversations?.some((c) => c.id === requested)) {
    activeId = requested;
    const { data } = await ctx.supabase.from("ai_messages").select("id, role, parts").eq("conversation_id", requested).eq("org_id", ctx.org.id).order("created_at");
    initial = (data ?? []) as UIMessage[];
  }
  const conversationId = activeId ?? randomUUID();

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <aside className="hidden lg:block">
        <ConversationList items={conversations ?? []} activeId={activeId} />
      </aside>
      <div className="grid gap-3">
        {!status.configured ? (
          <Card className="flex-row items-start gap-3 border-warning/30 bg-warning/5 px-5 py-4">
            <Settings2 className="mt-0.5 size-5 shrink-0 text-warning" />
            <div className="text-sm">
              <p className="font-medium">NEXUS AI necesita configuración</p>
              <p className="mt-1 text-muted-foreground">
                Falta la variable <code className="rounded bg-muted px-1">{status.missing}</code> para el proveedor <code className="rounded bg-muted px-1">{status.provider}</code>. Un
                administrador del servidor debe definirla (ver README → “Inteligencia artificial”). No se muestran respuestas simuladas.
              </p>
            </div>
          </Card>
        ) : null}
        <ChatPanel
          key={conversationId}
          conversationId={conversationId}
          initialMessages={initial}
          isNew={!activeId}
          prefill={prefill}
          configured={status.configured}
          orgName={ctx.org.name}
        />
      </div>
    </div>
  );
}
