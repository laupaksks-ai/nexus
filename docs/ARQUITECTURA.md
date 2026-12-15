# NEXUS REPAIR 2.0 — Plan de arquitectura y desarrollo

> Documento vivo. Se actualiza al cerrar cada fase. Última actualización: Fase 1.

## 1. Diagnóstico del repositorio (punto de partida)

| Aspecto | Estado encontrado |
| --- | --- |
| Producto existente | **VETGUARD** (gestión sanitaria animal), en `main`. Producto distinto a NEXUS REPAIR. |
| Framework | Next.js **16.5** (App Router, `proxy.ts`, Server Actions, `PageProps`/`LayoutProps` globales), React 19.3, TypeScript estricto. |
| Estilos | Tailwind CSS 4 + componentes Radix (estilo shadcn), Motion para microinteracciones. |
| Datos | Supabase (Postgres + Auth + Storage) con RLS en todas las tablas, funciones `security definer`, triggers de auditoría. |
| Validación | Zod 4. |
| IA | `@anthropic-ai/sdk` + alternativa Gemini solo para pruebas. |
| PDF / gráficos | `@react-pdf/renderer`, Recharts 3. |
| Tests | Vitest: unitarios y una suite de RLS contra Postgres real (shim mínimo de Supabase). |
| Entorno de esta sesión | Node 22, Postgres 16 local (para tests), sin credenciales de Supabase, WhatsApp ni Mercado Pago. |

**Decisión:** NEXUS REPAIR se construye en la rama de trabajo **reutilizando la infraestructura probada** de VETGUARD
(cliente Supabase SSR, resolución segura del tenant activo, patrón `authorize()` + RLS, kit de UI, animaciones,
manejo de errores, harness de tests de base de datos) y **reemplazando todo el dominio veterinario**. VETGUARD queda
intacto en `main` y en el historial de git; nada se pierde.

No se reutilizan las migraciones de VETGUARD: NEXUS usa un esquema nuevo. **Debe instalarse en un proyecto de
Supabase nuevo** (las tablas `profiles` y `audit_logs` chocarían con una base de VETGUARD).

## 2. Arquitectura

```
Navegador (móvil / escritorio)
   │  Server Components + Server Actions (sesión en cookies httpOnly)
   ▼
Next.js 16 (Vercel, runtime Node.js)
   ├─ proxy.ts ............ refresco de sesión + protección gruesa de rutas
   ├─ lib/auth ............ getTenantContext(): usuario → membresía → tenant activo (cookie validada)
   │                        authorize(permiso): control en servidor (primera barrera)
   ├─ modules/<dominio> ... server actions + componentes cliente por módulo
   ├─ server/<dominio> .... consultas solo-servidor (cliente con JWT del usuario ⇒ RLS)
   ├─ app/api ............. webhooks (Mercado Pago, WhatsApp), PDF, portal, cron de automatizaciones
   └─ server/integrations . adaptadores: IA (Anthropic), WhatsApp Cloud API, Mercado Pago
   ▼
Supabase
   ├─ Postgres: RLS por tenant + permisos granulares (segunda barrera, autoritativa)
   │            funciones transaccionales (stock, pagos, estados) con verificación de permisos
   ├─ Auth: email + contraseña, confirmación por correo
   └─ Storage: bucket privado, rutas por tenant, URLs firmadas
```

### Principios

1. **La base de datos es la autoridad.** Toda tabla de negocio lleva `tenant_id`; RLS usa
   `has_permission(tenant_id, 'permiso')`. El servidor repite el control para dar mensajes claros, pero nunca es la única barrera.
2. **El tenant nunca viene del cliente.** La cookie solo *sugiere* el tenant activo; se valida contra `tenant_members` leído con el JWT del usuario.
3. **Operaciones críticas = funciones SQL transaccionales.** Descontar stock, revertirlo, registrar pagos, cambiar estados,
   entregar equipos: una sola transacción, con bloqueo de fila y verificación de permisos dentro de la función.
4. **Columnas derivadas protegidas.** `products.stock`, `repair_orders.parts_cost`, `status`, etc. no se pueden
   actualizar directamente (privilegios por columna); solo cambian a través de las funciones.
5. **Historial inmutable.** Movimientos de stock, historial de estados, pagos (se anulan con motivo, no se borran) y auditoría.
6. **Clave de servicio solo donde no hay usuario:** webhooks, worker de automatizaciones y lecturas del portal público
   (estas últimas preferentemente por funciones `security definer` con token hasheado, sin clave de servicio).
7. **Integraciones honestas.** Sin credenciales, la integración se muestra como *no configurada*; nunca se simula una respuesta.

## 3. Multi-tenancy, roles y permisos

- `tenants` (negocio) ← `tenant_members` (usuario, rol, estado) → `profiles` (1:1 con `auth.users`).
- `roles` del sistema (`tenant_id` nulo): **owner** (Propietario), **admin** (Administrador), **technician** (Técnico),
  **receptionist** (Recepcionista), **accountant** (Contador). Preparado para roles personalizados por tenant.
- `permissions` (catálogo) + `role_permissions`. La matriz en `src/lib/auth/permissions.ts` es **idéntica** a la sembrada en SQL;
  un test verifica que no diverjan.

| Permiso | Propietario | Admin | Técnico | Recepción | Contador |
| --- | :-: | :-: | :-: | :-: | :-: |
| dashboard:read | ✔ | ✔ | ✔ | ✔ | ✔ |
| customers:read / write | ✔ | ✔ | lee | ✔ | lee |
| customers:delete | ✔ | ✔ | | | |
| repairs:read / write | ✔ | ✔ | ✔ | ✔ | lee |
| repairs:delete | ✔ | ✔ | | | |
| repairs:deliver_with_debt | ✔ | ✔ | | | |
| inventory:read | ✔ | ✔ | ✔ | ✔ | ✔ |
| inventory:write / adjust | ✔ | ✔ | | | |
| warranties:read / write | ✔ | ✔ | ✔ | ✔ | lee |
| finance:read | ✔ | ✔ | | | ✔ |
| payments:register / cash:operate | ✔ | ✔ | | ✔ | |
| expenses:write | ✔ | ✔ | | | ✔ |
| automations:manage / marketing:manage | ✔ | ✔ | | | |
| messages:send | ✔ | ✔ | ✔ | ✔ | |
| ai:use | ✔ | ✔ | ✔ | | ✔ |
| reports:read | ✔ | ✔ | | | ✔ |
| audit:read | ✔ | ✔ | | | ✔ |
| members:manage / settings:manage | ✔ | ✔ | | | |
| billing:manage | ✔ | | | | |

- **Estado de la suscripción:** `tenant_access(tenant)` devuelve `full` o `read_only`. Con prueba vencida o suscripción
  vencida fuera del período de gracia, el negocio sigue pudiendo **leer y exportar** sus datos, pero no escribir.
- **Super Admin** (`platform_admins`): ve métricas agregadas de la plataforma por funciones dedicadas.
  **No** tiene acceso libre a datos de clientes: el acceso de soporte requiere un permiso explícito del negocio
  (`support_access_grants`, con motivo y vencimiento) y queda auditado.

## 4. Esquema de base de datos

Migraciones versionadas en `supabase/migrations/` (y `supabase/instalar-todo.sql` para el SQL Editor).

| Migración | Contenido |
| --- | --- |
| `0001_foundation` | perfiles, tenants, contadores, permisos/roles, miembros, invitaciones, planes, suscripciones (prueba de 7 días), ajustes de plataforma, super admins, auditoría genérica |
| `0002_operations` | clientes (CRM), dispositivos, órdenes de reparación, historial de estados, fotos, repuestos usados, categorías, proveedores, productos, movimientos de stock, compras, políticas de garantía, garantías, reclamos |
| `0003_finance` | métodos de pago, cajas, pagos, egresos, ventas de mostrador, libro de movimientos (`financial_transactions`), saldos de órdenes |
| `0004_storage` | bucket privado `nexus` con políticas por tenant |
| `0005_phase2` | firma, búsquedas, stock bajo, resumen del panel |
| `0006_phase3_finance` | anulación de gastos y compras, movimientos de caja, series y desgloses de reportes, totales de cobros |
| `0007_phase4_automations` | `whatsapp_accounts` (token cifrado), `message_templates`, `automation_rules`, `automation_jobs` (cola), `message_logs`, `portal_tokens`, `notifications`; triggers de eventos y funciones del worker solo para `service_role` |
| Fase 5 | `ai_usage_logs`, conversaciones |
| Fase 6 | `subscription_payments`, `billing_events` (idempotencia de webhooks), `support_tickets`, `support_access_grants` |
| Marketing | `coupons`, `coupon_redemptions`, `customer_referrals`, `campaigns` |

### Reglas de dinero (para no mezclar conceptos)

| Concepto | Cálculo |
| --- | --- |
| **Facturación** | Importe final de las reparaciones *entregadas* en el período + ventas de mostrador. (Devengado: no depende de cuándo se cobró.) |
| **Costo de materiales** | Costo de los repuestos de esas reparaciones / ventas (costo al momento de usarlos). |
| **Gastos operativos** | Egresos del negocio (alcance `business`) del período. Los personales se registran aparte y no afectan la ganancia. |
| **Ganancia estimada** | Facturación − materiales − gastos operativos. |
| **Dinero en caja** | Apertura + pagos en efectivo − egresos en efectivo de la caja abierta. |
| **Cobrado** | Suma de pagos no anulados (todos los medios). Varios pagos parciales de una orden **no** se suman a la facturación: la orden factura una sola vez. |
| **Deuda** | Importe de la orden − pagos no anulados. |

La entrega de un equipo con saldo pendiente se **rechaza en la base de datos** salvo autorización explícita de alguien con
`repairs:deliver_with_debt`, que queda registrada.

## 5. Riesgos de seguridad identificados y mitigación

| Riesgo | Mitigación |
| --- | --- |
| Acceso cruzado entre negocios cambiando un ID en la URL o en la API | RLS en todas las tablas; IDs UUID; tests de aislamiento; el tenant nunca se toma del cliente. |
| Escalada de privilegios (un técnico ve finanzas) | Permisos granulares en RLS y en servidor; tests por rol. |
| Manipular stock o importes desde el cliente | Columnas derivadas sin privilegio de UPDATE; cambios solo por funciones transaccionales. |
| Enumeración de órdenes en el portal | Token aleatorio de 32 bytes, guardado como hash SHA-256, con vencimiento y revocación; rate limit; respuesta idéntica ante token inválido o vencido. |
| Webhooks falsos de pago | Validación de firma `x-signature` de Mercado Pago + consulta del estado real del pago a la API + idempotencia por `event id`. Nunca se activa una suscripción por el regreso del navegador. |
| Secretos expuestos | Solo `NEXT_PUBLIC_SUPABASE_URL/ANON_KEY` llegan al navegador; `server-only` en módulos con claves; `.env*` ignorado. |
| Datos sensibles (IMEI, teléfonos) | IMEI opcional; nunca se guardan contraseñas/patrones de desbloqueo (campo inexistente); el portal no muestra IMEI ni diagnósticos internos. |
| IA que inventa cifras o modifica datos | Herramientas de solo lectura con alcance del tenant y permisos del usuario; acciones que escriben requieren confirmación explícita; la respuesta cita los datos usados. |
| Super Admin curioso | Sin políticas RLS que le den acceso a datos de negocios; acceso de soporte por concesión temporal y auditada. |
| Abuso / fuerza bruta | Rate limiting en login, portal, IA y webhooks; límites por plan. |
| Archivos maliciosos | Bucket privado, validación del tipo real por firma, tamaño máximo, rutas `tenant_id/...`. |

## 6. Estructura de carpetas

```
src/
  app/
    (auth)/                 login, registro, recuperación
    (app)/                  panel del negocio (requiere tenant)
      dashboard/ repairs/ customers/ inventory/ finance/ warranties/
      automations/ marketing/ ai/ reports/ settings/
    (admin)/admin/          panel Super Admin
    portal/[token]/         portal público del cliente
    api/                    webhooks, PDF, cron
  components/ ui/ shared/ layout/ motion/ brand/ charts/
  lib/        auth/ supabase/ validation/ format, dates, errors, env
  modules/    <dominio>/actions.ts + formularios y vistas cliente
  server/     <dominio>.ts consultas solo-servidor; integrations/
supabase/migrations/        esquema versionado
tests/unit  tests/db        lógica pura y RLS/transacciones sobre Postgres real
docs/                       arquitectura, integraciones, despliegue
```

## 7. Roadmap técnico

| Fase | Alcance | Criterio de cierre |
| --- | --- | --- |
| **1 — Fundación** | Arquitectura, esquema completo de operaciones y finanzas, RLS, funciones transaccionales, auth, onboarding con prueba gratuita, sistema de diseño negro/rojo, shell responsive, equipo e invitaciones, auditoría | Migraciones aplican limpio; tests de RLS, permisos, stock y pagos en verde; typecheck, lint y build OK |
| **2 — Operación** | Dashboard con datos reales, Clientes/CRM, Reparaciones (estados, fotos, repuestos, comprobantes PDF), Inventario, Garantías | Flujos probados end-to-end |
| **3 — Finanzas** ✅ | Caja, pagos parciales, egresos, ventas, reportes y exportación | Cálculos verificados por tests |
| **4 — Automatizaciones** ✅ | Motor de eventos, cola con reintentos e idempotencia, WhatsApp Cloud API, notificaciones, portal del cliente | Cola probada; integración real o marcada "no configurada" |
| **5 — IA** | Nexus AI con herramientas de solo lectura, límites de consumo, informes | Tests de aislamiento de herramientas |
| **6 — SaaS** | Super Admin, planes, límites, Mercado Pago (suscripciones + webhooks) | Webhooks validados e idempotentes |
| **7 — Lanzamiento** | Auditoría de seguridad, E2E, rendimiento, documentación, despliegue | Checklist de lanzamiento |

## 8. Estado de avance

### Fase 1 — Fundación: terminada (2026-12-15)

**Verificado:**

- Las 4 migraciones aplican limpio en una base nueva. Ninguna tabla de `public` queda sin RLS.
- `npm run typecheck`, `npm run lint` y `npm run build` pasan sin errores.
- 61 tests en verde:
  - 30 unitarios.
  - 32 de base de datos, que incluyen el aislamiento entre negocios y la paridad de permisos y de normalización de teléfonos entre SQL y TypeScript.

**Correcciones hechas durante el cierre:**

- `guard_tenant_members` pasó a SECURITY INVOKER. Como SECURITY DEFINER, nunca aplicaba las reglas de jerarquía.
- Normalización de teléfonos argentinos (0, 15, +54 9) idéntica en SQL y TypeScript.
- `money()` interpreta "12.500" como doce mil quinientos (formato es-AR).
- Los correos con espacios al pegarlos ahora se recortan antes de validar.
- Los días restantes de la suscripción se calculan una sola vez, en el contexto del servidor.
- Se quitaron dependencias y cabeceras que solo usaba VETGUARD. La política de permisos del navegador ahora solo habilita la cámara.

**Falta, y no se declara terminado:**

- El esquema no se probó contra un proyecto de Supabase real; solo contra Postgres 16 con el shim `tests/db/supabase-shim.sql`. Antes de producción hay que aplicar `instalar-todo.sql` en un proyecto nuevo y recorrer el flujo de alta, invitación y cambio de rol.
- El flujo de la interfaz no tiene tests E2E (Fase 7).
- ~~Faltan los datos de demostración (`supabase/seed-demo.sql`). Se crean en la Fase 2 junto con las pantallas que los muestran, separados de las migraciones de producción.~~ Hecho en la Fase 2.

### Fase 2 — Operación: terminada en código y tests (2026-12-15)

**Qué se construyó:**

- Migración `20261216000005_phase2.sql`:
  - Firma de recepción (`set_repair_signature`, ruta limitada a la carpeta de la orden).
  - Fotos limitadas a `negocio/repairs/orden/` por CHECK.
  - Columna derivada `products.low_stock`.
  - Búsquedas `search_customers` y `search_repair_orders` (invoker: RLS aplica). Esta última filtra en curso, atrasadas, por estado o por técnico.
  - `set_default_warranty_policy` y `dashboard_summary`. El panel devuelve el dinero solo con `finance:read` y usa la zona horaria del negocio.
- Tipos de la base generados desde el esquema (`npm run db:types`) y clientes de Supabase tipados con `Database`.
- Pantallas de Clientes, Reparaciones (fotos, firma, repuestos, pagos, comprobante PDF), Inventario y Garantías. Panel de inicio con métricas reales. Navegación con los módulos nuevos.
- `supabase/seed-demo.sql`: negocio de demostración (`is_demo = true`), fuera de las migraciones y de `instalar-todo.sql`. Usa las mismas funciones que la app.

**Verificado:**

- `npm run typecheck`, `npm run lint` y `npm run build` sin errores.
- 78 tests en verde: 36 unitarios y 42 de base de datos (las 5 migraciones en una base nueva, más los de esta fase, incluida la paridad de transiciones de estado SQL/TS y la carga de la semilla demo).
- `instalar-todo.sql` regenerado y aplicado en una base nueva; la semilla demo corre sobre él.

**Decisiones:**

- Las reglas de negocio siguen en la base: las acciones del servidor validan con Zod y llaman funciones transaccionales; la interfaz no recalcula stock ni saldos.
- El IMEI se guarda completo (lo necesita la búsqueda) pero se muestra enmascarado; la lista de equipos que llega al navegador solo trae los últimos 4 dígitos.
- Las imágenes se comprimen en el navegador (1600 px, JPEG) y el servidor verifica el tipo real por los primeros bytes. Límite de 3,5 MB por foto.

**Falta, y no se declara terminado:**

- La interfaz no se probó contra un Supabase real: en este entorno no se pudo levantar PostgREST/Storage. Las consultas están tipadas contra el esquema generado y las funciones SQL tienen tests, pero falta recorrer en un proyecto real: alta de orden, fotos, firma, pagos, entrega, comprobante y garantías.
- ~~Pantalla de compras a proveedor~~: hecha en la Fase 3.
- Sin tests E2E de la interfaz (Fase 7).

### Fase 3 — Finanzas: terminada en código y tests (2026-12-15)

**Qué se construyó:**

- Migración `20261217000006_phase3_finance.sql`:
  - `void_expense`: los gastos se anulan solo por función (se quitó el UPDATE directo), con motivo, sin tocar una caja cerrada; la fecha de anulación la pone la base. Gastos con fecha futura rechazados.
  - `void_sale` ya no anula ventas cobradas en efectivo en una caja cerrada.
  - `void_purchase`: devuelve el stock (falla si ya se usó), revierte el costo promedio y anula el gasto; nuevo tipo de movimiento `purchase_return`.
  - `cash_register_movements`: cobros y egresos de una caja para quien la opera (recepción no ve gastos por RLS, pero sí los de su caja).
  - `finance_series` (día/semana/mes en la zona del negocio, con intervalos vacíos), `finance_breakdown` y `payments_totals` (invoker: suma solo lo que el usuario puede ver).
- Pantallas: Caja, Cobros, Gastos, Ventas (alta, listado, detalle, anulación), Compras (alta, listado, detalle, anulación), Reportes con gráfico y tabla equivalente, exportación CSV y Medios de pago en Configuración. Menú "Finanzas" visible según permisos (`canAny`).
- Aviso al cobrar o gastar en efectivo sin caja abierta.
- Se unificó la normalización de búsquedas (`searchTerm`) y la búsqueda de productos (una sola acción para repuestos, ventas y compras).

**Verificado:**

- `npm run typecheck`, `npm run lint` y `npm run build` sin errores.
- 97 tests en verde: 48 unitarios y 49 de base de datos.
- `instalar-todo.sql` (6 migraciones) aplicado en una base nueva; la semilla demo corre y sus cifras cuadran (efectivo esperado de la caja = apertura + cobros − gastos en efectivo).
- El gráfico de reportes se revisó con una captura (colores validados para fondo oscuro, tooltip y tabla).

**Falta, y no se declara terminado:**

- Como en la Fase 2, la interfaz no se probó contra un Supabase real.
- Las exportaciones traen hasta 50.000 filas por archivo (en bloques de 1.000).
- Sin tests E2E de la interfaz (Fase 7).

### Fase 4 — Automatizaciones: terminada en código y tests (2026-12-15)

**Qué se construyó:**

- Migración `20261218000007_phase4_automations.sql`:
  - **Eventos:** un trigger sobre `repair_status_history` encola un mensaje por regla activa. Las reglas programadas (equipo listo sin retirar, garantía por vencer) las encola `enqueue_scheduled_automations()`. La idempotencia está garantizada por `unique (tenant_id, dedupe_key)`.
  - **Cola:**
    - `claim_automation_jobs` toma trabajos con `FOR UPDATE SKIP LOCKED` y recupera los que dejó bloqueados un worker caído.
    - `complete_automation_job` decide el siguiente paso: enviado, reintento (1 min → 6 h), fallido con aviso a los administradores u omitido.
    - `record_message_status` aplica los estados de entrega, que solo avanzan.
  - Solo se encola si el negocio tiene WhatsApp **conectado** (verificado por el servidor) y el cliente es contactable.
  - **WhatsApp:**
    - El token se guarda cifrado (AES-256-GCM en el servidor). La columna no tiene permiso de lectura para usuarios.
    - El estado "conectado" solo lo puede marcar `service_role`.
  - **Portal:** el token es aleatorio y se guarda su hash. Vence, se puede revocar y lleva un contador de visitas. `portal_order()` es la única puerta pública y no expone IMEI, notas, diagnóstico, técnico ni apellido.
  - **Notificaciones por usuario:** orden asignada, stock bajo, mensaje fallido y WhatsApp con error.
  - Plantillas y reglas por defecto para negocios nuevos y existentes.
- **Servidor:**
  - Adaptador de WhatsApp Cloud API: texto o plantilla aprobada, errores clasificados (reintentable, definitivo, credenciales) y verificación de credenciales.
  - Worker y ruta `/api/cron/automations` protegida con `CRON_SECRET`, programada en `vercel.json`.
  - Webhook `/api/webhooks/whatsapp` con firma HMAC.
  - Envío inmediato con `after()` al cambiar el estado: es de mejor esfuerzo y, si no sale, el cron lo cubre.
- **Pantallas:** Automatizaciones (reglas, plantillas con variables y vista previa, historial de mensajes con reintentar y cancelar), Configuración → WhatsApp, panel "Seguimiento del cliente" en la orden, portal público `/portal/[token]` y campana más página de notificaciones.

**Decisiones:**

- Se usa la clave de servicio solo en el worker, el webhook y la verificación de WhatsApp. Las funciones que necesitan esa clave están concedidas únicamente a `service_role`.
- Cada negocio usa su propio número (no uno compartido de la plataforma). La app de Meta y el secreto del webhook son de la instalación.
- Los mensajes de texto libre solo llegan dentro de la ventana de 24 h de WhatsApp. Para avisos fuera de esa ventana se configura una plantilla aprobada por Meta; sin ella el error queda explicado y no se reintenta.
- Sin límite de pedidos en memoria para el portal, porque en serverless no es confiable. La protección principal es la entropía del token; además se recomienda el rate limit del Firewall de Vercel (ver `docs/INTEGRACIONES.md`).
- `SettingsNav` pasó a ser `SectionNav`, compartido entre Configuración y Automatizaciones.

**Verificado:**

- `npm run typecheck`, `npm run lint` y `npm run build` sin errores.
- 126 tests en verde: 66 unitarios y 60 de base de datos.
  - El worker se probó con un proveedor y una base simulados en el test: éxito, plantilla de Meta, reintento, token vencido y casos sin envío.
- `instalar-todo.sql` (7 migraciones) aplicado en una base nueva; la semilla demo carga.
- Con el servidor de producción:
  - el cron rechaza pedidos sin el secreto o con uno incorrecto;
  - el webhook responde la verificación de Meta, acepta un POST bien firmado y rechaza uno sin firma;
  - el portal sale con `no-referrer`, `noindex` y `no-store`.
- El portal se revisó con datos reales de la base local (captura en celular).

**Falta, y no se declara terminado:**

- Enviar un mensaje real: no hay credenciales de Meta en este entorno. El adaptador sigue la API documentada, pero ningún envío pasó por los servidores de Meta.
- Probar las pantallas internas contra un Supabase real.
- Aprobar el presupuesto desde el portal, bandeja de mensajes entrantes y correo electrónico como segundo canal.
