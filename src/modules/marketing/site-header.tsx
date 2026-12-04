import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

export function SiteHeader({ signedIn }: { signedIn: boolean }) {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-5">
        <Link href="/" aria-label="NEXUS, inicio">
          <Logo />
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
          <Link href="/#modulos" className="transition-colors hover:text-foreground">
            Módulos
          </Link>
          <Link href="/#ia" className="transition-colors hover:text-foreground">
            NEXUS AI
          </Link>
          <Link href="/#seguridad" className="transition-colors hover:text-foreground">
            Seguridad
          </Link>
          <Link href="/pricing" className="transition-colors hover:text-foreground">
            Precios
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {signedIn ? (
            <Button asChild size="sm">
              <Link href="/dashboard">Ir al panel</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link href="/login">Ingresar</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/signup">Empezar gratis</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-10 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Logo />
          <span className="hidden sm:inline">Your business. One intelligence.</span>
        </div>
        <div className="flex gap-5">
          <Link href="/pricing" className="hover:text-foreground">
            Precios
          </Link>
          <Link href="/login" className="hover:text-foreground">
            Ingresar
          </Link>
          <Link href="/signup" className="hover:text-foreground">
            Crear cuenta
          </Link>
        </div>
        <p>© {new Date().getFullYear()} NEXUS</p>
      </div>
    </footer>
  );
}
