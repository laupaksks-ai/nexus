"use client";

import { LogOut } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { clearSnapshot } from "@/lib/offline/db";
import { signOutAction } from "@/modules/auth/actions";

/**
 * Cierra la sesión y borra del dispositivo la copia de trabajo sin conexión y
 * las pantallas guardadas. Los registros pendientes de enviar se conservan.
 */
export function SignOutItem() {
  async function action() {
    await clearSnapshot().catch(() => undefined);
    navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR" });
    await signOutAction();
  }
  return (
    <form action={action}>
      <DropdownMenuItem asChild variant="destructive">
        <button type="submit" className="w-full">
          <LogOut />
          Cerrar sesión
        </button>
      </DropdownMenuItem>
    </form>
  );
}
