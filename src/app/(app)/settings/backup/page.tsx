import type { Metadata } from "next";
import { Download, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { authorize } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Respaldo" };

export default async function BackupPage() {
  const ctx = await authorize("data:export");
  const { data: last } = await ctx.supabase
    .from("audit_logs")
    .select("created_at, actor_id, metadata")
    .eq("org_id", ctx.org.id)
    .eq("action", "backup.exported")
    .order("created_at", { ascending: false })
    .limit(5);

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <div>
            <CardTitle>Respaldo de la organización</CardTitle>
            <CardDescription>
              Descargá una copia completa de {ctx.org.name} en formato JSON: animales, actuaciones, inspecciones, observaciones, casos y su bitácora, tareas, protocolos, alertas, análisis de IA y registro de auditoría.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <ul className="grid list-disc gap-1 pl-5 text-muted-foreground">
            <li>Incluye los registros anulados con su motivo: el historial no se pierde.</li>
            <li>Los archivos adjuntos se listan con su ruta en Storage; las imágenes y PDF se respaldan desde Supabase Storage.</li>
            <li>El archivo contiene datos personales (propietarios, contactos): guardalo cifrado y con acceso restringido.</li>
            <li>Cada descarga queda en la auditoría con su huella SHA-256 para verificar que el archivo no fue alterado.</li>
          </ul>
          <Button asChild className="w-fit">
            <a href="/api/export/backup" download>
              <Download />
              Descargar respaldo
            </a>
          </Button>
        </CardContent>
      </Card>

      <div className="grid content-start gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4 text-primary" />
              Copias automáticas
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            La base de datos se respalda con las copias diarias de Supabase (y recuperación a un punto en el tiempo en los planes que la incluyen). Este respaldo manual complementa esas copias y sirve para conservar o migrar los datos.
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Últimas descargas</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {(last ?? []).length === 0 ? <p className="text-muted-foreground">Todavía no se descargaron respaldos.</p> : null}
            {(last ?? []).map((l, i) => {
              const sha = (l.metadata as { sha256?: string } | null)?.sha256;
              return (
                <div key={i} className="rounded-lg border p-2">
                  <p>{formatDateTime(l.created_at, ctx.org.timezone)}</p>
                  {sha ? <p className="truncate font-mono text-xs text-muted-foreground" title={sha}>SHA-256 {sha.slice(0, 16)}…</p> : null}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
