import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Toaster } from "@/components/ui/sonner";
import Script from "next/script";
import { Splash, SPLASH_SCRIPT } from "@/components/motion/splash";
import { MotionProvider } from "@/components/motion/motion-provider";
import { NavProgress } from "@/components/motion/nav-progress";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "NEXUS REPAIR 2.0 — Gestión para servicios técnicos de celulares", template: "%s · NEXUS REPAIR" },
  description:
    "Reparaciones, clientes, inventario, finanzas, garantías y automatizaciones para servicios técnicos de celulares. Control total desde el celular o la computadora.",
  applicationName: "NEXUS REPAIR",
  appleWebApp: { capable: true, title: "NEXUS", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#0b0909",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  // Comportamiento de app instalada: sin zoom al tocar campos ni pellizcar.
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-AR" className={`dark ${GeistSans.variable} ${GeistMono.variable} h-full`} suppressHydrationWarning>
      <body className="min-h-full font-sans">
        <Script id="nx-splash" strategy="beforeInteractive">
          {SPLASH_SCRIPT}
        </Script>
        <Splash />
        <NavProgress />
        <MotionProvider>{children}</MotionProvider>
        <Toaster />
      </body>
    </html>
  );
}
