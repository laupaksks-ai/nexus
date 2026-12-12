import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FileDown, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { uuid } from "@/lib/validation/schemas";
import { AnalysisView, type AnalysisData } from "@/modules/intelligence/analysis-view";
import { getMembers, memberName } from "@/server/lookups";

export const metadata: Metadata = { title: "Análisis de VETGUARD Intelligence" };

export default async function AnalysisPage({ params }: PageProps<"/intelligence/[id]">) {
  const ctx = await requireOrg();
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const { data: a } = await ctx.supabase.from("ai_analyses").select("*, animals(id, code, name)").eq("org_id", ctx.org.id).eq("id", id).maybeSingle();
  if (!a) notFound();
  const [members, incidents] = await Promise.all([getMembers(ctx), ctx.supabase.from("incidents").select("id, code, title").eq("org_id", ctx.org.id).eq("ai_analysis_id", id)]);
  const animal = a.animals as unknown as { id: string; code: string; name: string | null } | null;
  const data = a.result as AnalysisData;
  return (
    <>
      <PageHeader
        eyebrow="VETGUARD Intelligence"
        title={data.suggested_title || "Análisis"}
        description={`${formatDateTime(a.created_at, ctx.org.timezone)} · ${memberName(members, a.created_by)}${a.image_count ? ` · ${a.image_count} imagen/es` : ""}`}
        actions={
          <>
            {can(ctx.role, "records:create") && !(incidents.data ?? []).length ? (
              <Button asChild>
                <Link href={`/incidents/new?analysis=${a.id}`}>
                  <ShieldAlert /> Registrar caso
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <a href={`/api/reports/analysis?id=${a.id}`} target="_blank" rel="noreferrer">
                <FileDown /> PDF
              </a>
            </Button>
          </>
        }
      />
      <div className="grid gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Consulta</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {animal ? (
              <p>
                Animal:{" "}
                <Link href={`/animals/${animal.id}`} className="text-primary hover:underline">
                  {animal.name ?? animal.code}
                </Link>
              </p>
            ) : null}
            <p className="whitespace-pre-wrap text-muted-foreground">{a.input_text}</p>
            {(incidents.data ?? []).map((c) => (
              <Link key={c.id} href={`/incidents/${c.id}`} className="text-primary hover:underline">
                Caso vinculado: {c.code} — {c.title}
              </Link>
            ))}
          </CardContent>
        </Card>
        <AnalysisView data={data} />
      </div>
    </>
  );
}
