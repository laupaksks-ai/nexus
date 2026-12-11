import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/shared/print-button";
import { requireOrg } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";
import { getAnimal } from "@/server/animal-detail";
import { logEvent } from "@/server/lookups";
import { animalQr } from "@/server/qr";

export const metadata: Metadata = { title: "Etiqueta QR" };

export default async function LabelPage({ params, searchParams }: PageProps<"/animals/[id]/label">) {
  const ctx = await requireOrg();
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const animal = await getAnimal(ctx, id);
  if (!animal) notFound();
  const sp = await searchParams;
  const copies = Math.min(12, Math.max(1, Number(sp.copies) || 1));
  const qr = await animalQr(animal.qr_token);
  await logEvent(ctx, "qr.label_printed", "animals", animal.id, { copies });

  return (
    <main className="mx-auto max-w-3xl p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-lg font-semibold">Etiqueta QR — {animal.code}</h1>
          <p className="text-sm text-neutral-600">El código solo abre la ficha a miembros autorizados de {ctx.org.name}. No contiene datos personales.</p>
        </div>
        <form className="flex items-center gap-2 text-sm">
          <label htmlFor="copies">Copias</label>
          <input id="copies" name="copies" type="number" min={1} max={12} defaultValue={copies} className="w-16 rounded border border-neutral-300 px-2 py-1" />
          <button className="rounded border border-neutral-300 px-3 py-1">Actualizar</button>
          <PrintButton />
        </form>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {Array.from({ length: copies }, (_, i) => (
          <figure key={i} className="flex break-inside-avoid flex-col items-center rounded-lg border border-neutral-300 p-3 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- data URL generada en el servidor */}
            <img src={qr.png} alt={`QR ${animal.code}`} className="size-36" />
            <figcaption className="mt-2 leading-tight">
              <span className="block font-mono text-sm font-bold">{animal.code}</span>
              {animal.name ? <span className="block text-sm">{animal.name}</span> : null}
              <span className="block text-[10px] text-neutral-600">
                {animal.species?.name} · VETGUARD
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
    </main>
  );
}
