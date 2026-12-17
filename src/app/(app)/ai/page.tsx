import type { Metadata } from "next";
import { KeyRound } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { requireOrg } from "@/lib/auth/session";
import { serverEnv } from "@/lib/env.server";
import { NexusChat } from "@/modules/ai/nexus-chat";
import type { AiMessage } from "@/modules/ai/actions";

export const metadata: Metadata = { title: "NEXUS AI" };
// Una consulta puede encadenar varias herramientas: se da margen a la función del servidor.
export const maxDuration = 300;

export default async function AiPage() {
  const ctx = await requireOrg("ai:use");
  const env = serverEnv();

  if (!env.ANTHROPIC_API_KEY) {
    return (
      <div className="grid gap-4">
        <PageHeader title="NEXUS AI" description="Asistente que responde preguntas sobre tu negocio con tus datos reales." />
        <Card>
          <CardHeader>
            <div className="flex items-start gap-3">
              <KeyRound className="mt-0.5 size-5 text-warning" />
              <div>
                <CardTitle>NEXUS AI todavía no está configurado</CardTitle>
                <CardDescription>Para activarlo hace falta una clave de la API de Claude, guardada solo en el servidor.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <ol className="ml-5 list-decimal space-y-1.5">
              <li>Creá una clave en console.anthropic.com → API Keys.</li>
              <li>
                En Vercel → tu proyecto → Settings → Environment Variables, agregá <code className="rounded bg-muted px-1">ANTHROPIC_API_KEY</code> con esa clave (sin el
                prefijo NEXT_PUBLIC_).
              </li>
              <li>
                Opcional: <code className="rounded bg-muted px-1">AI_DAILY_LIMIT</code> (consultas por día por comercio, por defecto 200) y{" "}
                <code className="rounded bg-muted px-1">ANTHROPIC_MODEL</code> (por defecto {env.ANTHROPIC_MODEL}).
              </li>
              <li>Volvé a desplegar el proyecto para que tome las variables.</li>
            </ol>
            <p className="text-muted-foreground">Mientras no esté configurado, NEXUS AI no responde nada: no se muestran respuestas de ejemplo ni datos inventados.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { data } = await ctx.supabase
    .from("ai_messages")
    .select("id, question, answer, status, created_at")
    .eq("org_id", ctx.org.id)
    .eq("user_id", ctx.user.id)
    .is("hidden_at", null)
    .neq("status", "error")
    .order("created_at", { ascending: false })
    .limit(30);
  const history = ((data ?? []) as AiMessage[]).reverse();

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-4">
      <PageHeader
        title="NEXUS AI"
        description={`Respuestas basadas solo en los datos de ${ctx.org.name}. Solo consulta: no registra ventas, pagos ni cambios de stock.`}
      />
      <NexusChat initial={history} timezone={ctx.org.timezone} />
    </div>
  );
}
