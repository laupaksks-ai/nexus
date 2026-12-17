import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Toaster } from "@/components/ui/sonner";
import { PwaRegister } from "@/components/pwa/pwa-register";
import Script from "next/script";
import { Splash, SPLASH_SCRIPT } from "@/components/motion/splash";
import { MotionProvider } from "@/components/motion/motion-provider";
import { NavProgress } from "@/components/motion/nav-progress";
import { THEME_SCRIPT } from "@/components/layout/theme-toggle";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "KIOSKO NEXUS — Gestión comercial inteligente", template: "%s · KIOSKO NEXUS" },
  description:
    "KIOSKO NEXUS es el sistema de gestión para kioscos y pequeños comercios: punto de venta rápido, stock, caja, finanzas, proveedores, fiados y análisis con IA.",
  applicationName: "KIOSKO NEXUS",
  appleWebApp: { capable: true, title: "KIOSKO NEXUS", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#0c1210",
  width: "device-width",
  initialScale: 1,
  // Comportamiento de app instalada: sin zoom al tocar campos ni pellizcar.
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-AR" className={`dark ${GeistSans.variable} ${GeistMono.variable} h-full`} style={{ colorScheme: "dark" }} suppressHydrationWarning>
      <body className="min-h-full font-sans">
        <Script id="kn-theme" strategy="beforeInteractive">
          {THEME_SCRIPT}
        </Script>
        <Script id="kn-splash" strategy="beforeInteractive">
          {SPLASH_SCRIPT}
        </Script>
        <Splash />
        <NavProgress />
        <MotionProvider>{children}</MotionProvider>
        <Toaster />
        <PwaRegister />
      </body>
    </html>
  );
}
