import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="flex flex-col items-center gap-6 text-center">
        <Logo />
        <div>
          <p className="text-6xl font-semibold tracking-tight text-silver-gradient">404</p>
          <p className="mt-2 text-muted-foreground">La página que buscás no existe o fue movida.</p>
        </div>
        <Button asChild variant="outline">
          <Link href="/">Volver al inicio</Link>
        </Button>
      </div>
    </main>
  );
}
