"use client";

import { LogOut } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { signOutAction } from "@/modules/auth/actions";

/** Cierra la sesión y borra del dispositivo las pantallas guardadas por el service worker. */
export function SignOutItem() {
  async function action() {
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
