# KIOSKO NEXUS

Sistema de gestión para kioscos y comercios de cercanía de Argentina: punto de venta, stock, caja, finanzas, proveedores, estadísticas y un asistente con IA que responde con los datos reales del negocio. PWA responsive (celular, tablet, PC), multi-comercio, en español, pesos argentinos y hora de Argentina.

> Los comprobantes que emite son **internos y no válidos como factura**. La estructura está preparada para integrar facturación electrónica (ARCA, ex AFIP) más adelante.

---

## Índice

1. [Estado por etapas](#estado-por-etapas)
2. [Funcionalidades](#funcionalidades)
3. [Stack y arquitectura](#stack-y-arquitectura)
4. [Seguridad y consistencia](#seguridad-y-consistencia)
5. [Instalación](#instalación)
6. [Variables de entorno](#variables-de-entorno)
7. [Despliegue en Vercel](#despliegue-en-vercel)
8. [Tests](#tests)
9. [Limitaciones conocidas](#limitaciones-conocidas)

---

## Estado por etapas

| Etapa | Contenido | Estado |
| --- | --- | --- |
| 1 · Fundación | Esquema Postgres, RLS multi-comercio, roles y permisos configurables, auditoría, configuración, layout, PWA | ✅ |
| 2 · Operaciones | Dashboard, Productos (CSV), Inventario, Punto de venta, Ventas y anulaciones, Caja y arqueo, Proveedores, Notificaciones | ✅ |
| 3 · Administración | Compras y pagos a proveedores, deuda con proveedores, comparación de costos, Finanzas (ingresos/egresos y resultado) | ✅ |
| 4 · Inteligencia | Estadísticas avanzadas (productos, categorías, horarios, días de stock, CSV), NEXUS AI con consultas controladas de solo lectura | ✅ |
| 5 · Calidad | Pruebas de punta a punta en navegador (escritorio y celular), accesibilidad WCAG 2.1 AA en modo claro y oscuro, uso con teclado, medición de rendimiento | ✅ |

Las secciones del menú solo aparecen cuando están terminadas: no hay botones ni pantallas de muestra.

## Funcionalidades

| Módulo | Qué hace |
| --- | --- |
| **Dashboard** | Facturación, ganancia bruta y margen, cantidad de ventas y ticket promedio, efectivo en caja, resultado operativo y gastos (con permiso de finanzas). Filtros Hoy / Ayer / 7 días / 30 días / mes actual / mes anterior / personalizado, con comparación contra el período anterior. Ventas por día u hora, medios de pago, más vendidos, stock bajo, vencimientos y últimos movimientos. Todo sale de la base: sin datos de ejemplo. |
| **Punto de venta** | Búsqueda instantánea por nombre, código o código de barras (sin acentos); lector USB (código + Enter), cámara del celular, `3*código` para cantidad, ítems “Varios” sin código, cantidades decimales para pesables, descuentos por ítem y generales (con permiso), pago en efectivo con “paga con” y vuelto, transferencia, tarjeta y medios configurables, pagos combinados. El carrito sobrevive a recargas y cada venta tiene un identificador único: reintentar nunca la duplica. Atajos F2 / F4. |
| **Ventas** | Historial filtrable por período, estado y número; comprobante interno imprimible; anulación con motivo (permiso `sales:cancel`) que repone stock, devuelve el efectivo, revierte finanzas y queda auditada. Sin el permiso “ver todas las ventas”, cada usuario ve solo las suyas. |
| **Productos** | Alta/edición con código interno automático, código de barras, categoría, marca, descripción, imagen, unidad, costo, precio, margen en vivo, stock mínimo, proveedor, control de vencimientos. Stock inicial registrado como movimiento. Baja lógica (y borrado solo sin historial). Importación y exportación CSV compatible con Excel en español. |
| **Inventario** | Stock bajo / sin stock, lotes por vencer o vencidos, productos sin ventas, valorización a costo y a venta, historial completo de movimientos con usuario. Ingresos, conteos, ajustes, pérdidas, roturas, vencidos y devoluciones con motivo; consumo de lotes FEFO. |
| **Caja** | Apertura con cambio inicial, ingresos, gastos, retiros y refuerzos, efectivo esperado en vivo, arqueo con conteo de billetes, diferencia y observación obligatoria fuera de tolerancia, historial de turnos imprimible. Varias cajas a la vez. |
| **Compras** | Compra recibida o pedido pendiente; búsqueda y escaneo de productos; costo sugerido (último del proveedor) con aviso si sube o baja; lotes y vencimientos; actualización opcional de costos; pago total, parcial o a deber, con efectivo de la caja o por otro medio; recepción posterior de pedidos; cancelación de pedidos sin pagos; deuda total y vencida por proveedor; comparación de costos entre proveedores. |
| **Proveedores** | Ficha de contacto, productos asociados, deuda pendiente y acceso a sus compras. |
| **Finanzas** | Ingresos y egresos del período (automáticos y manuales), egresos por categoría, resultado del negocio (facturación − costo de lo vendido − gastos), carga de gastos como alquiler, servicios o sueldos (pagados o no con la caja), anulación por contraasiento con motivo, categorías propias. |
| **Estadísticas** | Período con comparación contra el anterior: facturación, margen bruto, ticket promedio, ventas; evolución diaria, horarios y días de la semana; categorías con participación y margen; rankings de productos (más facturan, más unidades, más ganancia, mejor margen, menos vendidos, se agotan pronto según el ritmo de venta, sin ventas con stock inmovilizado). Exportación CSV. Ganancias solo con permiso de costos. |
| **NEXUS AI** | Chat que responde preguntas sobre el negocio (“¿cuánto vendí esta semana?”, “¿qué tengo que reponer?”, “¿cuánto le debo a cada proveedor?”) consultando la base con herramientas de **solo lectura**: resumen de ventas, ranking de productos, inventario, búsqueda de productos, caja, deuda con proveedores y finanzas. Cada herramienta respeta los permisos del usuario y el aislamiento entre comercios (corre con su sesión y RLS). No inventa cifras: si un dato no está, lo dice. No vende, no paga ni toca el stock. Historial por usuario (se puede ocultar), límite diario por comercio y registro de qué herramientas se usaron. Requiere `ANTHROPIC_API_KEY`; sin ella la pantalla explica cómo configurarlo y no muestra respuestas de ejemplo. |
| **Notificaciones** | Stock bajo y agotado, vencimientos, diferencias de caja, gastos altos y productos sin movimiento; se resuelven solas al corregir la causa y se configuran por comercio. |
| **Configuración** | Datos del comercio, reglas de negocio (stock negativo, días de aviso, tolerancia de caja…), usuarios e invitaciones, matriz de permisos por rol, medios de pago, categorías, auditoría. |

### Roles

| Rol | Por defecto |
| --- | --- |
| **Administrador** | Todo, incluida la gestión de usuarios y permisos. |
| **Encargado** | Dashboard, ventas, descuentos, anulaciones, productos y costos, inventario, caja e historial, compras, proveedores, finanzas, estadísticas, IA. |

Pensado para que el mismo encargado maneje todo el kiosco. Si querés limitar algo (por ejemplo, ver costos o anular ventas), los permisos del Encargado se cambian en Configuración → Permisos. Cada operación registra quién la hizo y cuándo.

## Stack y arquitectura

Next.js 16 (App Router, Server Components y Server Actions) · React 19 · TypeScript · Tailwind CSS 4 · Supabase (Postgres, Auth, RLS) · Vercel · Zod · Recharts · Vitest.

```
src/app/(app)/…        pantallas (servidor) por módulo
src/modules/<módulo>/  server actions + componentes cliente del módulo
src/server/            consultas de servidor (reportes, notificaciones)
src/lib/               formato es-AR, fechas, permisos, validación, CSV
supabase/migrations/   esquema, RLS y lógica transaccional (fuente de verdad)
tests/                 unitarios + base de datos (Postgres real)
```

**La lógica que mueve plata o stock vive en Postgres** (funciones `create_sale`, `cancel_sale`, `adjust_stock`, `open/close_cash_session`, `register_cash_movement`, `create_purchase`, …). Cada una valida permisos, toma precios y costos de la base (nunca del navegador), y registra venta + stock + caja + finanzas en una única transacción: o se guarda todo o nada.

**Dos libros separados**: `cash_movements` es el cajón físico (lo que debería haber al arquear) y `finance_movements` es lo cobrado y pagado por cualquier medio. Así se distinguen **facturación** (ventas), **ganancia bruta** (ventas − costo de lo vendido, con el costo del momento de la venta), **resultado operativo** (ganancia bruta − gastos) y **efectivo disponible** (caja). Una venta fiada factura pero no es ingreso hasta que se cobra.

**Multi-comercio**: todas las tablas llevan `org_id`; un usuario puede pertenecer a varios comercios con distinto rol.

## Seguridad y consistencia

- RLS en todas las tablas: nadie ve ni toca datos de otro comercio (verificado en tests).
- Ventas, ítems, pagos, movimientos de stock, caja y finanzas no se pueden escribir directo: solo a través de las funciones. Los movimientos son inmutables; las correcciones son movimientos nuevos.
- `products.stock` no es editable por columna: cambia solo con movimientos.
- Funciones internas sin permiso de ejecución; las públicas exigen membresía y permiso.
- Idempotencia por `client_uuid` en ventas y cobros.
- Auditoría automática de altas, cambios y bajas, y eventos de negocio (anulaciones, arqueos, ajustes).
- Claves de IA solo en variables de entorno del servidor.

## Instalación

Requisitos: Node 22+, una cuenta de Supabase (plan gratuito alcanza).

1. **Crear el proyecto en Supabase** → SQL Editor → pegar el contenido de `supabase/instalar-todo.sql` → Run. (Con Supabase CLI: `supabase db push` aplica `supabase/migrations/` en orden.)
2. Supabase → Authentication → URL Configuration: *Site URL* = tu URL (por ejemplo `http://localhost:3000`) y agregar `…/auth/callback` en *Redirect URLs*.
3. `cp .env.example .env.local` y completar las variables (ver abajo).
4. `npm install` y `npm run dev` → abrir `http://localhost:3000`, crear la cuenta y el comercio.

Al crear un comercio se cargan: medios de pago (Efectivo, Transferencia, Tarjeta de débito, Tarjeta de crédito, Billetera virtual / QR), categorías de productos y de finanzas, y la “Caja principal”.

Si cambiás las migraciones, regenerá el archivo único con `npm run db:bundle`.

## Variables de entorno

| Variable | Obligatoria | Dónde se obtiene |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Sí | Supabase → Project Settings → API → Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Sí | Supabase → Project Settings → API → clave `anon` / publishable |
| `NEXT_PUBLIC_APP_URL` | Recomendada | URL pública de la app, sin barra final |
| `ANTHROPIC_API_KEY` | Solo para NEXUS AI | console.anthropic.com → API Keys. **Solo servidor** (nunca con prefijo `NEXT_PUBLIC_`). |
| `ANTHROPIC_MODEL` | No | Por defecto `claude-opus-5-5` |
| `AI_DAILY_LIMIT` | No | Consultas de IA por comercio y día (200) |
| `TEST_DATABASE_URL` | Solo tests | Postgres local descartable |

No se usa la clave `service_role` en la app.

## Despliegue en Vercel

1. Importar el repositorio en Vercel (framework Next.js, sin configuración extra).
2. Cargar las variables de entorno de la tabla anterior en *Production* y *Preview*.
3. Deploy. Actualizar en Supabase la *Site URL* y las *Redirect URLs* con el dominio de Vercel.

## Tests

```bash
npm run typecheck
npm run lint
npm test                 # unitarios: formato es-AR, períodos, permisos, carrito, CSV, compras, herramientas de IA
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db
npm run e2e              # punta a punta en navegador (requiere Docker)
```

Los tests de base aplican todas las migraciones sobre un Postgres real y prueban: aislamiento entre comercios, permisos por rol y configurables, último administrador, ventas en efectivo con vuelto, pagos combinados, precios tomados de la base, idempotencia, atomicidad ante falta de stock, FEFO, anulaciones, inmutabilidad, compras, caja y arqueo, notificaciones, reportes, estadísticas, historial de NEXUS AI y auditoría.

### Punta a punta (Playwright)

`npm run e2e` levanta un Supabase mínimo en Docker (Postgres de Supabase + GoTrue + PostgREST, con un gateway local que imita al de Supabase), aplica `supabase/instalar-todo.sql`, compila la app apuntando a ese entorno y corre las pruebas en Chromium. Claves y contraseñas de ese entorno son locales y de prueba (`e2e/keys.ts`); no sirven para producción. `E2E_KEEP=1 npm run e2e` deja los contenedores levantados y `npm run e2e:down` los borra.

| Prueba | Qué verifica |
| --- | --- |
| Acceso | Registro → alta del comercio → dashboard; rutas privadas piden sesión; contraseña incorrecta; un comercio no ve productos de otro. |
| Operación diaria | Alta de producto con stock inicial → apertura de caja → venta con lector (`2*código`) y vuelto → anulación con motivo (repone stock y efectivo) → arqueo contando billetes y cierre sin diferencia. |
| Compras | Compra recibida con pago parcial por transferencia: suma stock, total y saldo correctos, deuda visible en Proveedores. |
| Teclado | Venta completa sin mouse (escaneo, `3*código`, F4, Enter, “Nueva venta”); enlace “Saltar al contenido”. |
| Celular (Pixel 7) | Sin desborde horizontal en las pantallas principales; apertura de caja y venta desde el celular. |
| Accesibilidad | axe-core (WCAG 2.0/2.1 A y AA) sin violaciones graves ni críticas en login y las 15 pantallas, en modo claro y oscuro. |

### Rendimiento

Medido con la compilación de producción en un celular emulado (Pixel 7, 4G lento de 1,6 Mbps con 150 ms de latencia y CPU 4× más lenta), carga en frío sin caché ni service worker:

| Pantalla | JavaScript (comprimido) | FCP | LCP |
| --- | --- | --- | --- |
| Login / Dashboard / Punto de venta / Estadísticas | ≈ 260 KB | ≈ 0,9 s | 1,3–2,2 s |

La mayor parte del JavaScript es la base de React y Next.js. Los gráficos (recharts) se descargan aparte, solo en las pantallas que los muestran, y el service worker deja los recursos en caché para las visitas siguientes.

## Limitaciones conocidas

- **Costo de productos**: el permiso `products:view_cost` oculta costos y márgenes en la interfaz, pero la columna es legible por cualquier miembro del comercio a nivel base de datos.
- **Sin conexión**: la app requiere conexión para vender (garantiza stock y caja consistentes). Sin red muestra una pantalla de aviso; el carrito en curso queda guardado en el dispositivo.
- **Lector por cámara**: usa la API nativa `BarcodeDetector` (Chrome/Edge en Android y escritorio). En iPhone usá un lector Bluetooth/USB o escribí el código.
- **Facturación electrónica**: no incluida. Los comprobantes son internos.
- **NEXUS AI**: usa la API de Claude (modelo `claude-opus-5-5` por defecto) con *fallbacks* del lado del servidor activados: si el modelo principal rechaza una consulta, la API la reintenta con un modelo alternativo. Cada consulta tiene costo según el uso de la cuenta de Anthropic; `AI_DAILY_LIMIT` lo acota. Las preguntas y respuestas se guardan en la tabla `ai_messages` del comercio.
