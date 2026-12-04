import { AppShell } from "@/components/layout/app-shell";
import { requireOrg } from "@/lib/auth/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const ctx = await requireOrg();
  return <AppShell ctx={ctx}>{children}</AppShell>;
}
