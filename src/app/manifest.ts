import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "KIOSKO NEXUS — Gestión comercial inteligente",
    short_name: "KIOSKO NEXUS",
    description: "Punto de venta, stock, caja y finanzas de tu kiosco, desde la PC, la tablet o el celular.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0c1210",
    theme_color: "#0c1210",
    lang: "es-AR",
    categories: ["business", "finance", "productivity"],
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Vender", url: "/pos" },
      { name: "Caja", url: "/cash" },
      { name: "Productos", url: "/products" },
    ],
  };
}
