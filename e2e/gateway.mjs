// Gateway mínimo que imita a Kong de Supabase para las pruebas E2E locales:
//   /auth/v1/*  → GoTrue (puerto 9999)
//   /rest/v1/*  → PostgREST (puerto 3001)
// Solo para desarrollo/pruebas. NO se usa en producción.
import http from "node:http";

const PORT = Number(process.env.E2E_GATEWAY_PORT ?? 54321);
const routes = [
  { prefix: "/auth/v1", target: { host: "127.0.0.1", port: Number(process.env.E2E_AUTH_PORT ?? 9999) } },
  { prefix: "/rest/v1", target: { host: "127.0.0.1", port: Number(process.env.E2E_REST_PORT ?? 3001) } },
];
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "access-control-expose-headers": "content-range, x-total-count",
};

http
  .createServer((req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, CORS).end();
      return;
    }
    const route = routes.find((r) => req.url.startsWith(`${r.prefix}/`) || req.url === r.prefix);
    if (!route) {
      res.writeHead(404, CORS).end("not found");
      return;
    }
    const headers = { ...req.headers, host: `${route.target.host}:${route.target.port}` };
    const upstream = http.request(
      { ...route.target, method: req.method, path: req.url.slice(route.prefix.length) || "/", headers },
      (up) => {
        res.writeHead(up.statusCode ?? 502, { ...up.headers, ...CORS });
        up.pipe(res);
      },
    );
    upstream.on("error", (e) => res.writeHead(502, CORS).end(String(e)));
    req.pipe(upstream);
  })
  .listen(PORT, () => console.log(`[e2e-gateway] http://localhost:${PORT}`));
