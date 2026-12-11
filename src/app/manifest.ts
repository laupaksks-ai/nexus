import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "VETGUARD — Animal Health Intelligence",
    short_name: "VETGUARD",
    description: "Registro, vigilancia y prevención en sanidad animal. Funciona en el campo, incluso sin conexión.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0f1726",
    theme_color: "#0f1726",
    lang: "es",
    categories: ["productivity", "medical", "business"],
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Nueva inspección", url: "/inspections/new" },
      { name: "Modo campo (sin conexión)", url: "/field" },
      { name: "Escanear QR o caravana", url: "/scan" },
    ],
  };
}
