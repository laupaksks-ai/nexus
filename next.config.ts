import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Todas las rutas de la app son por usuario y negocio (auth + RLS):
  // se renderizan dinámicamente.
  poweredByHeader: false,
  experimental: {
    // Volver a una pantalla vista hace menos de 30 s es instantáneo (sin esperar
    // al servidor). Guardar cualquier cambio invalida esta caché.
    staleTimes: { dynamic: 30 },
    // Fotos de reparaciones: se comprimen en el navegador (≤ 1600 px, JPEG); el límite de
    // Vercel para el cuerpo de una petición es 4,5 MB.
    serverActions: { bodySizeLimit: "4mb" },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          // Cámara solo para fotos del equipo en reparación, desde este origen. Nada más.
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
        ],
      },
      {
        // Portal del cliente: el token va en la URL. Que no se filtre por Referer,
        // no se indexe y no quede en cachés compartidas.
        source: "/portal/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
