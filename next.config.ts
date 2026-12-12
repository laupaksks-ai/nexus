import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Todas las rutas de la app son por usuario y organización (auth + RLS):
  // se renderizan dinámicamente.
  poweredByHeader: false,
  experimental: {
    // Volver a una pantalla vista hace menos de 30 s es instantáneo (sin esperar
    // al servidor). Guardar cualquier cambio invalida esta caché.
    staleTimes: { dynamic: 30 },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Cámara (fotos, QR, caravanas), micrófono (dictado) y GPS (inspecciones): solo este origen.
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), payment=()" },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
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
