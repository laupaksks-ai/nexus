"use client";

import { LogOut } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { signOutAction } from "@/modules/auth/actions";

export function SignOutItem() {
  return (
    <form action={signOutAction}>
      <DropdownMenuItem asChild variant="destructive">
        <button type="submit" className="w-full">
          <LogOut />
          Cerrar sesión
        </button>
      </DropdownMenuItem>
    </form>
  );
}
