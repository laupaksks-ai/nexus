/* KIOSKO NEXUS service worker (PWA instalable).
 * - Recursos estáticos de Next (/_next/static): cache-first (son inmutables).
 * - Navegación: network-first; sin conexión se muestra /offline.
 * - API y datos: siempre de red (nunca se guardan respuestas con datos).
 * Las ventas requieren conexión para garantizar la consistencia de stock y
 * caja. FIELD_PAGES queda como punto de extensión para un modo sin conexión
 * futuro (cola idempotente: las ventas ya llevan client_uuid).
 */
const VERSION = "kiosko-nexus-v1";
const STATIC_CACHE = `${VERSION}-static`;
const PAGE_CACHE = `${VERSION}-pages`;
const OFFLINE_URL = "/offline";
const FIELD_PAGES = [];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(PAGE_CACHE)
      .then((c) => c.add(new Request(OFFLINE_URL, { cache: "reload" })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isFieldPage(url) {
  return FIELD_PAGES.some((p) => url.pathname === p);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) return;

  if (url.pathname.startsWith("/_next/static/") || /\.(?:woff2|svg|png|ico)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(STATIC_CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Solo se guardan las pantallas de campo (sin query) y nunca redirecciones al login.
          if (res.ok && !res.redirected && isFieldPage(url)) {
            const copy = res.clone();
            caches.open(PAGE_CACHE).then((c) => c.put(url.pathname, copy));
          }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(PAGE_CACHE);
          if (isFieldPage(url)) {
            const hit = await cache.match(url.pathname);
            if (hit) return hit;
          }
          return (await cache.match(OFFLINE_URL)) || new Response("Sin conexión", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
        }),
    );
  }
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "CACHE_URLS" && Array.isArray(data.urls)) {
    const urls = data.urls.filter((u) => typeof u === "string" && u.startsWith(self.location.origin)).slice(0, 200);
    event.waitUntil(caches.open(STATIC_CACHE).then((c) => Promise.all(urls.map((u) => c.add(u).catch(() => undefined)))));
  }
  if (data.type === "CACHE_FIELD_PAGES") {
    event.waitUntil(
      caches.open(PAGE_CACHE).then((c) =>
        Promise.all(
          FIELD_PAGES.map((p) =>
            fetch(p, { credentials: "same-origin" })
              .then((res) => (res.ok && !res.redirected ? c.put(p, res) : undefined))
              .catch(() => undefined),
          ),
        ),
      ),
    );
  }
  if (data.type === "CLEAR") {
    // Al cerrar sesión: se borran las pantallas guardadas (pueden contener datos de la organización).
    event.waitUntil(caches.delete(PAGE_CACHE).then(() => caches.open(PAGE_CACHE)).then((c) => c.add(OFFLINE_URL).catch(() => undefined)));
  }
});
