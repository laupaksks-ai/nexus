import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Toaster } from "@/components/ui/sonner";
import { PwaRegister } from "@/components/pwa/pwa-register";
import Script from "next/script";
import { Splash, SPLASH_SCRIPT } from "@/components/motion/splash";
import { MotionProvider } from "@/components/motion/motion-provider";
import { NavProgress } from "@/components/motion/nav-progress";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "VETGUARD — Animal Health Intelligence", template: "%s · VETGUARD" },
  description:
    "VETGUARD es la plataforma de inteligencia y gestión de sanidad animal: registro de animales, inspecciones de campo, alertas, calendario sanitario, informes y asistente de IA.",
  applicationName: "VETGUARD",
  appleWebApp: { capable: true, title: "VETGUARD", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#0f1726",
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
    <html lang="es" className={`dark ${GeistSans.variable} ${GeistMono.variable} h-full`} suppressHydrationWarning>
      <body className="min-h-full font-sans">
        <Script id="vg-splash" strategy="beforeInteractive">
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
