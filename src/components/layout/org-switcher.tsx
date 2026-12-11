"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { useServerAction } from "@/hooks/use-server-action";
import { switchOrganizationAction } from "@/modules/organizations/actions";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { initials } from "@/lib/format";

export interface OrgOption {
  id: string;
  name: string;
  role: Role;
  isDemo: boolean;
}

export function OrgSwitcher({ current, options }: { current: OrgOption; options: OrgOption[] }) {
  const router = useRouter();
  const { run, pending } = useServerAction(switchOrganizationAction, { onSuccess: () => router.refresh() });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-border/80 bg-card/60 p-2 text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        disabled={pending}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary/30 to-info/30 text-xs font-semibold text-foreground ring-1 ring-primary/30">
          {initials(current.name)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{current.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {ROLE_LABELS[current.role]}{current.isDemo ? " · Demostración" : ""}
          </span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Tus organizaciones</DropdownMenuLabel>
        {options.map((o) => (
          <DropdownMenuItem key={o.id} onSelect={() => o.id !== current.id && void run(o.id)}>
            <span className="flex size-6 items-center justify-center rounded-md bg-muted text-[10px] font-semibold">{initials(o.name)}</span>
            <span className="flex-1 truncate">{o.name}</span>
            {o.isDemo ? <Badge variant="warning">Demo</Badge> : null}
            {o.id === current.id ? <Check className="!text-primary" /> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/onboarding?new=1">
            <Plus />
            Crear organización
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
