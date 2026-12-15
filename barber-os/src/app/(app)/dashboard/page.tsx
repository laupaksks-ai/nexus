import type { Metadata } from "next";
import { requireTenant } from "@/lib/auth/session";
import { resolveRange } from "@/lib/dates";
import { DashboardView } from "@/modules/dashboard/dashboard-view";
import { getDashboard } from "@/server/dashboard";

export const metadata: Metadata = { title: "Panel" };

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const ctx = await requireTenant("dashboard:view");
  const sp = await searchParams;
  const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const range = resolveRange({ range: str(sp.range), from: str(sp.from), to: str(sp.to) }, ctx.tenant.timezone);
  const { summary, upcoming } = await getDashboard(ctx, range);
  return (
    <DashboardView
      tenant={ctx.tenant}
      firstName={ctx.profile?.full_name?.split(" ")[0]}
      summary={summary}
      upcoming={upcoming}
      range={range}
      requestedMetric={str(sp.metric)}
      denied={sp.denied === "1"}
    />
  );
}
