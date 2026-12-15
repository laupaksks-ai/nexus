import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PublicShell } from "@/components/layout/public-shell";
import { formatPhone } from "@/lib/phone";
import { createClient } from "@/lib/supabase/server";
import { BookingFlow, type PublicPage } from "@/modules/booking/booking-flow";

const getPage = cache(async (slug: string): Promise<PublicPage | null> => {
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("public_booking_page", { p_slug: slug });
  if (error) throw error;
  if (!data) return null;
  const page = data as PublicPage;
  return {
    ...page,
    services: page.services.map((s) => ({ ...s, price: Number(s.price), deposit_amount: Number(s.deposit_amount) })),
    employees: page.employees.map((e) => ({ ...e, service_ids: e.service_ids ?? [] })),
  };
});

export async function generateMetadata({ params }: PageProps<"/b/[slug]">): Promise<Metadata> {
  const page = await getPage((await params).slug);
  if (!page) return { title: "Barbería no disponible" };
  return { title: `Reservá en ${page.tenant.name}`, description: `Turnos online en ${page.tenant.name}${page.tenant.city ? `, ${page.tenant.city}` : ""}.`, robots: page.tenant.is_demo ? { index: false } : undefined };
}

export default async function PublicBookingPage({ params }: PageProps<"/b/[slug]">) {
  const page = await getPage((await params).slug);
  if (!page) notFound();
  const where = [page.tenant.address, page.tenant.city].filter(Boolean).join(", ");
  return (
    <PublicShell name={page.tenant.name} subtitle={[where, page.tenant.phone ? formatPhone(page.tenant.phone) : null].filter(Boolean).join(" · ") || "Reservá tu turno online"} demo={page.tenant.is_demo}>
      <BookingFlow page={page} />
    </PublicShell>
  );
}
