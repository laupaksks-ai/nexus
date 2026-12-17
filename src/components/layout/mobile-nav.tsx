"use client";

import { useState, type ReactNode } from "react";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { Logo } from "@/components/brand/logo";

export function MobileNav({ header, allowed, notificationCount }: { header: ReactNode; allowed: string[]; notificationCount: number }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Abrir menú">
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="gap-5 overflow-y-auto p-4">
        <SheetTitle className="px-1 pt-1">
          <Logo />
        </SheetTitle>
        {header}
        <SidebarNav allowed={allowed} onNavigate={() => setOpen(false)} notificationCount={notificationCount} />
      </SheetContent>
    </Sheet>
  );
}
