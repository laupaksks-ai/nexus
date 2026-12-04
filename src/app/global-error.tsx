"use client";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="es" className="dark">
      <body style={{ background: "#0b0a10", color: "#eee", fontFamily: "system-ui", display: "grid", placeItems: "center", minHeight: "100vh" }}>
        <div style={{ textAlign: "center" }}>
          <h1>Algo salió mal</h1>
          <p style={{ opacity: 0.7 }}>Ocurrió un error inesperado. Ya quedó registrado.</p>
          <button onClick={reset} style={{ marginTop: 16, padding: "8px 16px", borderRadius: 8, background: "#8b5cf6", color: "white", border: 0, cursor: "pointer" }}>
            Reintentar
          </button>
        </div>
      </body>
    </html>
  );
}
