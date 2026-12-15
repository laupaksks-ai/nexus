# BARBER OS — Arquitectura

> “Tu barbería. Un sistema. Más crecimiento.”

Este documento responde a la “primera instrucción” del proyecto: análisis del
repositorio, arquitectura propuesta, esquema inicial, riesgos, fases,
estructura de carpetas y plan de pruebas. Las decisiones tomadas sin
información explícita están marcadas con **[Decisión]**.

---

## 0. Análisis del repositorio existente

El repositorio `nexus` contiene **VETGUARD**, otra aplicación en producción
(gestión sanitaria animal) con Next.js 16.5, Supabase, RLS y tests sobre
Postgres real.

**[Decisión]** BARBER OS se construye como **aplicación independiente en
`barber-os/`**, sin modificar VETGUARD. Se reutilizan los patrones que ya
están probados en ese código (cliente Supabase con cookies en `proxy.ts`,
`getClaims()`, autorización doble servidor + RLS, tests de RLS sobre
PostgreSQL con un “shim” de Supabase, componentes Radix). En Vercel se
despliega como proyecto propio con *Root Directory* = `barber-os`.

---

## 1. Arquitectura propuesta

Monolito modular (sin microservicios):

```
                ┌──────────────────────────── Vercel ───────────────────────────┐
 Navegador /    │  Next.js 16 (App Router)                                       │
 PWA ──────────►│   proxy.ts ─ refresco de sesión + protección gruesa de rutas   │
                │   app/ (Server Components)  ─ lectura con el JWT del usuario   │
                │   modules/*/actions.ts (Server Actions) ─ validación Zod +      │
                │        authorize(permiso) ─ escritura con el JWT del usuario   │
                │   app/api/* (Route Handlers) ─ webhooks MP/WhatsApp, cron      │
                │   server/* ─ servicios de dominio (solo servidor)              │
                └──────────────┬───────────────────────────────┬────────────────┘
                               │ JWT del usuario (anon key)    │ service_role (solo webhooks/cron)
                       ┌───────▼───────────────────────────────▼──────┐
                       │ Supabase: Postgres + RLS + Auth + Storage    │
                       │  · políticas por tenant y permiso            │
                       │  · funciones security definer acotadas       │
                       │  · restricciones (EXCLUDE) contra doble turno│
                       │  · triggers de auditoría                     │
                       └──────────────────────────────────────────────┘
   Externos (fases 4-5): Mercado Pago · WhatsApp Business Platform · IA (API) · e-mail transaccional
```

Principios:

1. **La base de datos es la autoridad final.** Toda lectura/escritura de
   negocio corre con el JWT del usuario, por lo que RLS se aplica siempre.
   La clave `service_role` solo se usará en webhooks y tareas programadas,
   nunca en flujos de usuario.
2. **Autorización doble**: `authorize(permiso)` en el servidor (mensajes
   claros, UX) + `has_permission()` en las políticas RLS (seguridad real).
   La matriz de permisos vive en la tabla `role_permissions`; la copia en
   TypeScript se verifica contra la base en un test.
3. **Multi-tenant por fila** (`tenant_id` en cada entidad) con FKs
   compuestas `(tenant_id, id)`: es imposible referenciar un barbero,
   servicio o cliente de otra barbería aunque se conozca su UUID.
4. **Lógica de negocio separada de la UI**: `src/server` y `src/lib` no
   importan React; los componentes solo presentan.
5. **Integraciones detrás de adaptadores** (`src/server/integrations/*`)
   que reportan “pendiente de configuración” si faltan credenciales.

### Stack

Next.js 16.5 · React 19 · TypeScript estricto · Tailwind 4 · componentes
Radix con convenciones shadcn/ui · Supabase (Postgres 15+, Auth, Storage,
RLS) · Zod · Recharts · Vitest · Vercel.

---

## 2. Multi-tenancy y roles

| Rol | Ámbito | Resumen |
| --- | --- | --- |
| **Super Admin** | Plataforma (`platform_admins`) | Planes, precios, barberías, suspensión. **No** es miembro de los tenants: no lee clientes ni turnos. Accesos sensibles auditados. |
| **Owner** | Barbería | Todo, incluida la suscripción y la transferencia de propiedad. |
| **Manager** | Barbería | Operación completa y finanzas; no gestiona la suscripción ni otros owners. |
| **Receptionist** | Barbería | Agenda de todos, clientes, cobros en mostrador. Sin finanzas ni configuración. |
| **Barber** | Barbería | Su agenda, sus clientes atendidos, sus métricas. Sin finanzas globales. |

Funciones SQL (`security definer`, `search_path=''`):

- `is_member(tenant)`, `has_permission(tenant, permiso)`, `is_platform_admin()`
- `current_role_in(tenant)`

---

## 3. Esquema de base de datos

Convenciones: `uuid` PK, `tenant_id` + `unique (tenant_id, id)` para FKs
compuestas, `created_at/updated_at`, importes `numeric(12,2)`, horarios en
`timestamptz` y zona horaria por barbería, borrado lógico (`active`,
`archived_at`) en lugar de borrar historial.

### Fase 1 (creadas)

| Tabla | Propósito |
| --- | --- |
| `tenants` | Barbería: nombre, slug (link público), logo, dirección, teléfono, zona horaria, moneda, `is_demo`. |
| `profiles` | Usuario (1:1 con `auth.users`). |
| `roles`, `permissions`, `role_permissions` | Catálogo y matriz de permisos (datos, no código). |
| `memberships` | Usuario ↔ barbería con rol. Protección del último owner. |
| `invitations` | Invitación por enlace (token aleatorio, guardado como hash SHA-256, vence a los 7 días). |
| `platform_admins` | Super Admins de BARBER OS. |
| `plans` | Planes y precios configurables (START/PRO/AI como datos iniciales). |
| `subscriptions` | Estado: `trial`, `active`, `past_due`, `suspended`, `cancelled`. Solo la plataforma la modifica. |
| `services` | Servicios: duración, precio, buffer, activo. |
| `employees` | Barberos/personal: usuario opcional, comisión %, color, activo. |
| `employee_services` | Servicios habilitados por barbero. |
| `working_hours` | Horario semanal por barbero. |
| `breaks` | Descansos semanales por barbero. |
| `customers` | Clientes (teléfono normalizado único por barbería, consentimiento de marketing con fecha). |
| `appointments` | Turnos. **`EXCLUDE USING gist (employee_id WITH =, tstzrange(starts_at, ends_at) WITH &&)`** para estados activos: la doble reserva es imposible a nivel de base. |
| `appointment_events` | Historial inmutable de cambios de estado (trigger). |
| `payments` | Cobros (solo inserción; las correcciones serán asientos inversos — fase 3). |
| `audit_logs` | Auditoría por trigger: actor, acción, antes/después. Inmutable. |
| `notifications` | Notificaciones internas por usuario. |

### Fases siguientes (diseñadas, se crean al construir el módulo)

| Fase | Tablas |
| --- | --- |
| 2 | `time_off` (bloqueos/feriados), `waitlist_entries` (creadas). Las señas quedan como monto informativo en `services`/`appointments`; el cobro y su retención llegan con Mercado Pago (fase 4). |
| 3 | `commissions`, `expenses`, `cash_registers`, `cash_movements`, `products`, `suppliers`, `inventory_movements`, `purchases` |
| 4 | `billing_events` (webhooks idempotentes por `provider_event_id` único), `invoices` |
| 5 | `integrations`, `message_templates`, `message_logs`, `campaigns`, `coupons`, `loyalty_transactions`, `referrals`, `ai_usage`, `ai_actions` |

**[Decisión]** No se crean tablas vacías de fases futuras: cada tabla nace
con su módulo, su RLS y sus tests (regla “no funcionalidades falsas”).

---

## 4. Riesgos técnicos

| Riesgo | Impacto | Mitigación |
| --- | --- | --- |
| Fuga de datos entre barberías | Crítico | RLS en todas las tablas, FKs compuestas, trigger que impide cambiar `tenant_id`, suite de aislamiento con dos barberías. |
| Doble reserva por concurrencia | Alto | Restricción `EXCLUDE` (gist) + test con dos conexiones simultáneas. |
| Reservas públicas abusivas (spam) | Alto | Fase 2 (hecho): funciones públicas acotadas, límite por barbería (30 reservas online / 10 min), turnos activos por teléfono, duplicados y lista de espera limitada. Pendiente al desplegar: límite por IP en el firewall de Vercel. |
| Zonas horarias / DST | Medio | `timestamptz`, zona por barbería, cálculos de disponibilidad en SQL con `AT TIME ZONE`. |
| Webhooks de pago duplicados o falsos | Crítico | Fase 4: firma `x-signature` de Mercado Pago, consulta del pago a la API, tabla con `provider_event_id` único. |
| Costos de IA / WhatsApp descontrolados | Alto | Fase 5: `ai_usage` con presupuesto mensual por tenant y corte duro; costos por mensaje registrados. |
| Bloqueo del número de WhatsApp | Alto | Solo API oficial (Cloud API), plantillas aprobadas, consentimiento explícito. |
| Escalabilidad (miles de tenants) | Medio | Índices por `tenant_id`, métricas en SQL agregadas, paginación, sin N+1. |
| Ley 25.326 (datos personales) | Alto | Consentimiento registrado, minimización, exportación/borrado a pedido, Super Admin sin acceso a clientes. |
| Dependencia de funciones `security definer` | Medio | `search_path=''`, verificación explícita de `auth.uid()` y permisos dentro de cada función, tests. |

---

## 5. Fases

| Fase | Contenido | Estado |
| --- | --- | --- |
| 1 | Arquitectura, diseño visual, autenticación, multi-tenancy, base de datos, dashboard inicial | Completada |
| 2 | Reservas públicas, agenda, servicios, empleados, clientes | Completada |
| 3 | Finanzas, caja, comisiones, inventario, reportes | Pendiente |
| 4 | Mercado Pago, suscripciones, Super Admin, planes | Pendiente |
| 5 | WhatsApp, automatizaciones, BARBER AI | Pendiente |
| 6 | Seguridad, pruebas E2E, optimización, PWA, despliegue | Pendiente |

---

## 6. Estructura de carpetas

```
barber-os/
  docs/                     arquitectura, base de datos, despliegue
  supabase/
    migrations/             SQL versionado (orden por timestamp)
    seed/demo.sql           datos ficticios de demostración (marcados is_demo)
  src/
    app/
      (auth)/               login, registro, recuperación
      (app)/                pantallas autenticadas por barbería
        dashboard/ settings/ …
      auth/                 callback y cambio de contraseña
      onboarding/           creación de la barbería
      invite/[token]/       aceptación de invitaciones
      setup/                aviso de configuración faltante
    components/
      ui/                   primitivas (shadcn/Radix)
      shared/               piezas reutilizables (tarjetas, estados vacíos…)
      layout/               shell, sidebar, navegación móvil
      charts/               gráficos
      brand/                logo
    modules/<módulo>/       acciones de servidor + formularios del módulo
    server/                 consultas y servicios de dominio (solo servidor)
    lib/                    utilidades puras: permisos, validación, fechas, errores
    hooks/                  hooks de cliente
    types/                  tipos de dominio
  tests/
    unit/                   lógica pura
    db/                     migraciones + RLS + concurrencia sobre Postgres real
```

---

## 7. Plan de pruebas

| Nivel | Qué cubre | Herramienta |
| --- | --- | --- |
| Unitarias | Matriz de permisos, esquemas Zod (slug, teléfono AR, horarios), rangos de fechas y período anterior, mapeo de errores de base, redirecciones seguras | Vitest |
| Base de datos | Migraciones aplican limpias; `create_tenant` crea owner + prueba; **aislamiento total entre dos barberías** en cada tabla; permisos por rol (barbero no ve cobros, recepción no edita la barbería); FKs compuestas rechazan referencias cruzadas; `tenant_id` inmutable; **doble reserva imposible** (secuencial y concurrente); auditoría escrita e inmutable; planes/suscripciones no editables por tenants; invitaciones; último owner; paridad matriz TS ↔ SQL; métricas del dashboard | Vitest + `pg` sobre PostgreSQL 16 con shim de Supabase |
| Build | Tipado estricto, lint, `next build` | tsc, ESLint, Next |
| E2E (fase 6) | Registro → barbería → servicio → reserva pública → cobro; móvil | Playwright |
| Manual por fase | Recorrido en celular (360 px) y escritorio | Checklist en PROJECT_STATUS.md |

Los tests de base se ejecutan con `TEST_DATABASE_URL` apuntando a un
PostgreSQL descartable (crean y borran su propia base).
