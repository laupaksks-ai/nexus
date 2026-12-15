# NEXUS REPAIR 2.0

SaaS multi-negocio para servicios técnicos de celulares: reparaciones, clientes, inventario, finanzas, garantías, automatizaciones, WhatsApp, portal del cliente y Nexus AI. Cada negocio (tenant) tiene su propio panel. NEXUS tiene un panel central de Super Admin.

> Estado: **Fases 2 (Operación), 3 (Finanzas) y 4 (Automatizaciones) terminadas en código y tests; falta probarlas contra un proyecto de Supabase real y, la 4, contra una cuenta real de WhatsApp Business.** La interfaz cubre reparaciones, clientes, inventario, garantías, caja, cobros, gastos, ventas, compras, reportes, automatizaciones por WhatsApp, portal del cliente y notificaciones, además de la cuenta, el equipo, la suscripción y la auditoría. Plan completo y decisiones en [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md).

---

## Índice

1. [Qué funciona hoy](#qué-funciona-hoy)
2. [Stack](#stack)
3. [Seguridad y aislamiento entre negocios](#seguridad-y-aislamiento-entre-negocios)
4. [Instalación local](#instalación-local)
5. [Configurar Supabase](#configurar-supabase)
6. [Variables de entorno](#variables-de-entorno)
7. [Tests](#tests)
8. [Despliegue](#despliegue)
9. [Pendiente por fase](#pendiente-por-fase)

---

## Qué funciona hoy

**Interfaz (probada con build, lint y typecheck):**

- Registro, inicio de sesión, recuperación de contraseña y confirmación por correo (Supabase Auth).
- Onboarding: crear el negocio con 7 días de prueba gratuita, plan Pro.
- Cambio de negocio para usuarios que trabajan en varios.
- Datos del negocio: razón social, CUIT, zona horaria (por defecto Córdoba), prefijo de órdenes y condiciones del comprobante.
- Equipo con invitaciones por enlace (el token solo se guarda como hash, vence a los 7 días), cambio de rol, suspensión y baja. Respeta el límite de usuarios del plan.
- Suscripción: estado real, días restantes, límites del plan y aviso de solo lectura al vencer. **El cobro con Mercado Pago todavía no está habilitado**, y la pantalla lo dice.
- Auditoría: registro de cambios con qué cambió, quién y cuándo.
- **Panel de inicio** con métricas reales del negocio: órdenes en curso por estado, listas para retirar, atrasadas, stock bajo, garantías por vencer y reclamos. Cobrado del día y del mes, facturación y saldo a cobrar solo para quien tiene permiso de finanzas.
- **Reparaciones:** alta con cliente nuevo o existente y equipo, búsqueda por número, cliente, teléfono, modelo o IMEI, filtros (en curso, listas, atrasadas, por técnico). Detalle con cambio de estado según las reglas, edición, repuestos de stock o externos, pagos parciales y anulación con motivo, fotos (comprimidas en el navegador, guardadas en Storage privado), firma del cliente y comprobante de recepción en PDF. La entrega exige saldo cero o la autorización de deuda.
- **Clientes:** listado con búsqueda sin acentos y por teléfono en cualquier formato, segmentos, aviso de duplicados al cargar, ficha con equipos, historial, facturado y deuda, enlace de WhatsApp, archivo y baja. El IMEI se muestra enmascarado.
- **Inventario:** productos con stock mínimo y aviso de stock bajo, ajustes con motivo, movimientos inmutables enlazados a la orden, categorías y proveedores.
- **Garantías:** vigentes, por vencer, con reclamo, vencidas y anuladas; reclamos con resolución; políticas configurables con una por defecto.
- **Caja:** apertura con efectivo inicial, cobros y gastos en efectivo de la caja abierta, cierre con arqueo (esperado, contado y diferencia) e historial de cierres.
- **Cobros:** todos los pagos del período (reparaciones y ventas), totales por medio de pago, filtros y anulados visibles.
- **Gastos:** del negocio y personales, por categoría, con anulación con motivo. No se puede anular un gasto en efectivo de una caja ya cerrada.
- **Ventas de mostrador:** productos del inventario o ítems libres, cliente opcional; descuentan stock y quedan cobradas. Se anulan devolviendo el stock.
- **Compras a proveedores:** ingresan stock, actualizan el costo promedio y, si se pagaron, generan el gasto. Se anulan revirtiendo stock, costo y gasto.
- **Reportes:** facturación, ganancia estimada, cobrado y gastos con comparación contra el período anterior; evolución por día/semana/mes; cobrado por medio; gastos por categoría; rentabilidad por tipo de servicio; productos más usados. Exportación CSV de cobros, gastos, ventas y reparaciones entregadas.
- **Medios de pago** configurables (se desactivan, no se borran).
- **Automatizaciones por WhatsApp** (API oficial de Meta, número de cada negocio): reglas por cambio de estado, recordatorio de retiro y garantía por vencer; plantillas editables con variables y vista previa; cola con reintentos; historial con estado de entrega (enviado, entregado, leído). Envío manual de una plantilla desde la orden. Sin cuenta conectada no se envía nada y las pantallas lo dicen. Configuración en [`docs/INTEGRACIONES.md`](docs/INTEGRACIONES.md).
- **Portal del cliente:** enlace privado por orden (vence y se puede revocar) con estado, avance, saldo, garantía y contacto del negocio; nunca muestra IMEI ni notas internas. Se comparte copiándolo, por WhatsApp desde el celular del local, o automáticamente con `{{enlace}}`.
- **Notificaciones** en la campana: orden asignada, stock bajo, mensajes no enviados y errores de WhatsApp.
- Diseño negro/rojo responsive para celular, tablet y escritorio, con navegación inferior en móviles.

**Base de datos (probada con tests sobre Postgres real):**

- Clientes con detección de duplicados por teléfono normalizado o nombre, referidos y consentimiento de marketing con fecha.
- Equipos con IMEI. No hay campo para contraseñas de desbloqueo, a propósito.
- Órdenes de reparación con 10 estados, historial y transiciones validadas.
  - No se entrega sin pago total o deuda autorizada.
  - La garantía se crea automáticamente al entregar.
- Inventario:
  - Movimientos inmutables y costo promedio ponderado.
  - El stock nunca queda negativo.
  - Al usar un repuesto se descuenta y al quitarlo se repone.
- Compras, que generan su gasto.
- Pagos parciales idempotentes que nunca superan el saldo, y anulación con motivo.
- Ventas, gastos del negocio y personales separados, y caja con apertura, cierre y diferencia.
- Resumen financiero con facturación, materiales, gastos, ganancia, cobrado y por cobrar, cada uno por separado.

## Stack

Next.js 16 (App Router, Server Actions, `proxy.ts`) · React 19 · TypeScript estricto · Tailwind CSS 4 · componentes Radix accesibles · Zod 4 · Supabase (Postgres, Auth, Storage, RLS) · Vitest · Vercel.

## Seguridad y aislamiento entre negocios

- **Todas las tablas de negocio tienen `tenant_id` y RLS.** La app usa solo la clave anónima con el JWT del usuario. No existe `service_role` en el código.
- **Permisos granulares** (27 claves) para Propietario, Administrador, Técnico, Recepcionista y Contador. La matriz es la misma en SQL y en TypeScript, y un test lo verifica.
- **Operaciones de dinero y stock en funciones transaccionales.** Cada una verifica el permiso y el estado de la suscripción. Las columnas derivadas (stock, saldo, costo) no se pueden escribir directamente.
- **Jerarquía de roles:** un administrador no puede ascenderse ni tocar al propietario, y siempre queda al menos un propietario activo.
- Suscripción vencida: solo lectura.
- Auditoría automática de cambios.
- Cabeceras de seguridad, sin redirecciones abiertas y CSV protegido contra inyección de fórmulas.

## Instalación local

Requisitos: **Node.js 22 o superior**, npm y un proyecto de Supabase.

```bash
npm install
cp .env.example .env.local   # completá las variables
npm run dev                  # http://localhost:3000
```

Si faltan las variables de Supabase, la app muestra **/setup** con los pasos pendientes.

```bash
npm run typecheck   # tipos de rutas + TypeScript
npm run lint        # ESLint
npm test            # tests unitarios
npm run test:db     # tests de base de datos (requiere TEST_DATABASE_URL)
npm run build       # compilación de producción
npm run db:types    # regenera src/types/database.ts desde la base (requiere TEST_DATABASE_URL)
npm run sql:bundle  # regenera supabase/instalar-todo.sql desde las migraciones
```

Los tipos de `src/types/database.ts` se generan del esquema real: después de cambiar una migración, corré `npm run db:types` para que TypeScript detecte columnas o funciones que ya no existen.

## Configurar Supabase

1. Creá un proyecto **nuevo** en [supabase.com](https://supabase.com), dedicado a NEXUS. No lo instales sobre una base que ya tenga tablas `profiles` o `audit_logs`. Copiá la **Project URL** y la **anon public key** (*Project Settings → API*) a `.env.local`.
2. Aplicá el esquema con una de estas opciones:
   - **CLI:** `supabase link --project-ref <ref>` y después `supabase db push`.
   - **SQL Editor:** pegá `supabase/instalar-todo.sql`, que contiene las 6 migraciones en orden.
3. Verificá en *Storage* que exista el bucket **`nexus`** y que sea **privado**. Las fotos y firmas de las reparaciones se guardan ahí y se muestran con enlaces firmados que vencen.
4. En *Authentication → URL Configuration*:
   - **Site URL:** la URL pública de la app.
   - **Redirect URLs:** `https://<tu-dominio>/auth/callback` y `http://localhost:3000/auth/callback`.
5. Para producción, configurá un SMTP propio en *Authentication → Emails*.
6. (Opcional) Para dar acceso de Super Admin de plataforma, ejecutá en el SQL Editor:
   `insert into public.platform_admins (user_id) select id from auth.users where email = '<tu-correo>';`
7. Los precios de los planes vienen en 0 ("sin configurar"). Se cargan desde el panel de Super Admin (Fase 6) o editando `subscription_plans`.
8. (Opcional, **nunca en producción**) Datos de demostración: en un proyecto aparte, registrate con un usuario, editá el correo al principio de `supabase/seed-demo.sql` y ejecutalo. Crea un negocio marcado como demo (`tenants.is_demo`) con clientes, productos, órdenes en distintos estados, una caja abierta, una venta, una compra y gastos, usando las mismas funciones que la app. También tiene las plantillas y reglas de mensajes por defecto, pero sin WhatsApp conectado.

## Variables de entorno

Están documentadas en [`.env.example`](.env.example). Solo son obligatorias `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` y `NEXT_PUBLIC_APP_URL`. Para enviar mensajes hacen falta además `SUPABASE_SERVICE_ROLE_KEY`, `NEXUS_ENCRYPTION_KEY` y `CRON_SECRET`, y para los estados de entrega `WHATSAPP_APP_SECRET` y `WHATSAPP_VERIFY_TOKEN` (todas solo del servidor; ver [`docs/INTEGRACIONES.md`](docs/INTEGRACIONES.md)). Las claves de Anthropic y Mercado Pago se usan en fases posteriores. Ninguna integración aparece como conectada si falta su clave.

## Tests

- `tests/unit`: teléfonos argentinos, importes en formato es-AR, permisos, validaciones, redirecciones seguras, CSV, mensajes de error, fechas en la zona del negocio, IMEI, transiciones de estado, el comprobante PDF, períodos de reportes, variaciones, líneas de venta/compra, exportaciones, plantillas de mensajes, cifrado del token de WhatsApp, firma de webhooks, armado y errores de la API de WhatsApp, y el worker de la cola con un proveedor simulado en el test (éxito, reintento, token vencido, cliente no contactable).
- `tests/db`: aplica todas las migraciones en una base descartable y prueba lo siguiente:
  - Acceso entre negocios (lectura, escritura y funciones con IDs de otro negocio), acceso anónimo, permisos por rol y escalada de roles.
  - Columnas protegidas.
  - Reparaciones, entregas con deuda, garantías, stock, compras, pagos parciales, ganancia, caja y ventas.
  - Prueba vencida, límite de usuarios, invitaciones y duplicados.
  - Paridad entre el SQL y TypeScript (permisos, teléfonos y transiciones de estado).
  - Fase 2: búsquedas de clientes y órdenes sin fugas entre negocios, filtro de atrasadas, rutas de firma y fotos limitadas a su orden, panel sin dinero para quien no tiene finanzas, política de garantía por defecto, stock bajo derivado y carga de los datos de demostración.
  - Fase 3: anulación de gastos y compras (con caja cerrada, con stock ya usado, por rol), movimientos de caja visibles para recepción y no para otros, reportes que cuadran con el resumen y totales de cobros según quién puede ver pagos.
  - Fase 4: plantillas y reglas por defecto; encolado por cambio de estado sin WhatsApp conectado, con cliente que no quiere mensajes o sin celular; toma de la cola sin duplicar entre workers; reintentos con espera creciente y aviso al agotarlos; estados de entrega que no retroceden; envío manual por rol; variables de plantilla válidas; token de WhatsApp ilegible para usuarios; reglas programadas que encolan una sola vez; desconexión; portal sin datos internos, con enlaces vencidos o revocados que no abren; notificaciones solo para su destinatario.

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db
```

## Despliegue

En Vercel: importá el repositorio y cargá las variables de `.env.example` en *Settings → Environment Variables*. `NEXT_PUBLIC_APP_URL` debe ser el dominio final. Después agregá ese dominio a las Redirect URLs de Supabase. `vercel.json` programa el worker de mensajes (`/api/cron/automations`) cada 15 minutos.

## Pendiente por fase

| Fase | Pendiente |
| --- | --- |
| 2, 3 y 4 | Probar las pantallas contra un proyecto de Supabase real (Storage incluido) y los envíos contra una cuenta real de WhatsApp Business. |
| 4 — Pendientes menores | Aprobar el presupuesto desde el portal; bandeja de mensajes entrantes; correo electrónico como segundo canal. |
| 5 — IA | Nexus AI con herramientas de solo lectura por negocio. |
| 6 — SaaS | Panel Super Admin y Mercado Pago (suscripciones y webhooks firmados). |
| 7 — Lanzamiento | E2E, auditoría de seguridad y rendimiento. |
