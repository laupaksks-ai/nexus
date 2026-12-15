"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronsUpDown, Plus, Store } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { switchTenantAction } from "@/modules/tenants/actions";

export interface TenantOption {
  id: string;
  name: string;
  role: Role;
  isDemo: boolean;
}

export function TenantSwitcher({ current, options }: { current: TenantOption; options: TenantOption[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  function select(id: string) {
    if (id === current.id) return;
    start(async () => {
      const r = await switchTenantAction(id);
      if (!r.ok) toast.error(r.error);
      else router.refresh();
    });
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={pending}
        className="pressable flex w-full cursor-pointer items-center gap-3 rounded-xl border border-border bg-card/60 px-3 py-2.5 text-left hover:border-silver/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary">
          <Store className="size-4 text-silver" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{current.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {ROLE_LABELS[current.role]}
            {current.isDemo ? " · Demo" : ""}
          </span>
        </span>
        <ChevronsUpDown className="size-4 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Tus barberías</DropdownMenuLabel>
        {options.map((o) => (
          <DropdownMenuItem key={o.id} onSelect={() => select(o.id)}>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{o.name}</span>
              <span className="block text-xs text-muted-foreground">
                {ROLE_LABELS[o.role]}
                {o.isDemo ? " · Demo" : ""}
              </span>
            </span>
            {o.id === current.id ? <Check className="text-silver" /> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/onboarding?new=1">
            <Plus />
            Nueva barbería
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
