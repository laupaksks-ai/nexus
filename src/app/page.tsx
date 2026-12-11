import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  BellRing,
  BookOpenCheck,
  BrainCircuit,
  CalendarDays,
  ClipboardCheck,
  FileText,
  Map,
  PawPrint,
  QrCode,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { getUser } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "VETGUARD — Animal Health Intelligence",
  description:
    "Plataforma profesional de inteligencia y gestión de sanidad animal: registro de animales, inspecciones de campo sin conexión, alertas, calendario sanitario, informes PDF y asistente de IA responsable.",
};

const MODULES = [
  { icon: PawPrint, title: "Registro inteligente", text: "Ficha completa por animal: identificación, caravana o microchip, fotos, historial sanitario y detección de duplicados." },
  { icon: ClipboardCheck, title: "Inspecciones de campo", text: "Formularios rápidos desde el celular, varios animales por jornada, GPS y fotografías. Funciona sin conexión." },
  { icon: BellRing, title: "Motor de alertas", text: "Vencimientos, tareas atrasadas y casos sin resolver. Los criterios clínicos se activan solo con revisión veterinaria." },
  { icon: CalendarDays, title: "Calendario sanitario", text: "Vacunaciones, desparasitaciones, controles y seguimientos. Protocolos por especie, sujetos a validación profesional." },
  { icon: BrainCircuit, title: "VETGUARD Intelligence", text: "Ordena lo observado, señala riesgos y prioriza la consulta veterinaria. No diagnostica ni indica medicamentos." },
  { icon: QrCode, title: "Códigos QR", text: "Etiqueta cada animal: al escanearla se abre su ficha, solo para personas autorizadas de la organización." },
  { icon: Map, title: "Mapa sanitario", text: "Establecimientos, casos y zonas de seguimiento. Las ubicaciones precisas nunca se publican." },
  { icon: FileText, title: "Informes PDF", text: "Individual, inspección, incidentes, vacunación, mensual y epidemiológico, con firma y fecha verificable." },
  { icon: BookOpenCheck, title: "Bioseguridad", text: "Biblioteca de prevención, listas de verificación e inspecciones de bioseguridad registrables." },
];

export default async function LandingPage() {
  const session = await getUser().catch(() => null);
  const cta = session ? { href: "/dashboard", label: "Ir al panel" } : { href: "/signup", label: "Crear cuenta" };
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link href="/" aria-label="VETGUARD, inicio">
            <Logo />
          </Link>
          <nav className="flex items-center gap-2">
            {session ? null : (
              <Button asChild variant="ghost" size="sm">
                <Link href="/login">Ingresar</Link>
              </Button>
            )}
            <Button asChild size="sm">
              <Link href={cta.href}>{cta.label}</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div className="absolute inset-0 bg-grid opacity-40 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
          <div className="absolute left-1/2 top-[-14rem] size-[40rem] -translate-x-1/2 rounded-full bg-primary/20 blur-[150px]" />
          <div className="relative mx-auto max-w-6xl px-5 pb-20 pt-20 text-center sm:pt-28">
            <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium text-primary animate-fade-in">
              <ShieldCheck className="size-3.5" /> Animal Health Intelligence
            </p>
            <h1 className="mx-auto mt-6 max-w-4xl text-balance text-5xl font-semibold leading-[1.05] tracking-tight sm:text-7xl animate-fade-up">
              Registrar, vigilar y <span className="text-gradient">prevenir.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-pretty text-lg text-muted-foreground animate-fade-up [animation-delay:80ms]">
              VETGUARD es el centro de trabajo de los equipos de sanidad animal: caballos, bovinos, perros, gatos, ovejas, cabras y otras especies, en un solo lugar, desde la
              oficina o desde el campo.
            </p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3 animate-fade-up [animation-delay:140ms]">
              <Button asChild size="lg">
                <Link href={cta.href}>
                  {cta.label} <ArrowRight />
                </Link>
              </Button>
              {session ? null : (
                <Button asChild size="lg" variant="outline">
                  <Link href="/login">Ya tengo cuenta</Link>
                </Button>
              )}
            </div>
            <p className="mt-4 text-xs text-muted-foreground">Al crear tu cuenta podés explorar una organización de demostración con datos 100 % ficticios.</p>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {MODULES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="surface rounded-2xl border border-border p-6 transition-colors hover:border-primary/30">
                <span className="flex size-10 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                  <Icon className="size-5" />
                </span>
                <h3 className="mt-4 font-medium">{title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 pb-20">
          <div className="grid gap-6 rounded-3xl border border-border bg-card/50 p-8 md:grid-cols-3 md:p-10">
            <div className="md:col-span-1">
              <WifiOff className="size-6 text-primary" />
              <h2 className="mt-3 text-2xl font-semibold tracking-tight">Pensado para el campo</h2>
            </div>
            <ul className="grid gap-3 text-sm text-muted-foreground md:col-span-2 sm:grid-cols-2">
              <li>· Aplicación instalable en el celular (PWA).</li>
              <li>· Fichas disponibles sin conexión una vez sincronizadas.</li>
              <li>· Inspecciones, observaciones e incidentes guardados en el dispositivo.</li>
              <li>· Sincronización sin duplicados al volver la señal.</li>
              <li>· Dictado por voz y escaneo de QR o caravanas.</li>
              <li>· Roles: Administrador, Supervisor, Inspector y Consulta.</li>
            </ul>
          </div>
          <p className="mx-auto mt-10 max-w-3xl text-center text-xs leading-relaxed text-muted-foreground">
            VETGUARD es una herramienta de registro, organización y prevención. La información que brinda VETGUARD Intelligence es orientativa y educativa: no constituye un
            diagnóstico ni una prescripción, y no reemplaza la evaluación de un profesional veterinario matriculado.
          </p>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 py-8 text-xs text-muted-foreground sm:flex-row">
          <Logo />
          <p>© {new Date().getFullYear()} VETGUARD · Animal Health Intelligence</p>
        </div>
      </footer>
    </div>
  );
}
