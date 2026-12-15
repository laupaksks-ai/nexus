import { AppShell } from "@/components/layout/app-shell";
import { requireTenant } from "@/lib/auth/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const ctx = await requireTenant();
  return <AppShell ctx={ctx}>{children}</AppShell>;
}
