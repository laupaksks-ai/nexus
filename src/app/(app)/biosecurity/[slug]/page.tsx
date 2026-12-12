import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { PrintButton } from "@/components/shared/print-button";
import { requireOrg } from "@/lib/auth/session";
import { LIBRARY } from "@/lib/biosecurity";

export async function generateMetadata({ params }: PageProps<"/biosecurity/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  return { title: LIBRARY.find((a) => a.slug === slug)?.title ?? "Bioseguridad" };
}

export default async function ArticlePage({ params }: PageProps<"/biosecurity/[slug]">) {
  await requireOrg();
  const { slug } = await params;
  const a = LIBRARY.find((x) => x.slug === slug);
  if (!a) notFound();
  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/biosecurity" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary print:hidden">
        <ArrowLeft className="size-4" /> Centro de bioseguridad
      </Link>
      <PageHeader eyebrow="Biblioteca de bioseguridad" title={a.title} description={a.summary} actions={<PrintButton />} />
      <Card>
        <CardContent className="grid gap-6 pt-6">
          {a.sections.map((s) => (
            <section key={s.heading}>
              <h2 className="mb-2 font-semibold">{s.heading}</h2>
              <ul className="grid gap-1.5 text-sm">
                {s.points.map((p, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-2 size-1 shrink-0 rounded-full bg-primary" aria-hidden />
                    {p}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <p className="border-t border-border pt-4 text-xs text-muted-foreground">
            Contenido general de prevención. Ante signos de enfermedad, consultá a un profesional veterinario. Para enfermedades de denuncia obligatoria, seguí las
            indicaciones de la autoridad sanitaria (en Argentina, SENASA).
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
