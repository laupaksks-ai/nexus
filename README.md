# NEXUS — AI Business Intelligence Platform

> **Your business. One intelligence.**

NEXUS es una plataforma SaaS multiempresa de inteligencia de negocios para pymes. En un solo lugar reúne finanzas, ventas, clientes (CRM), inventario, un detector de oportunidades, predicciones e informes, junto con **NEXUS AI**: un asistente que responde sobre el negocio usando solo los datos autorizados de la empresa activa, sin inventar cifras.

![Landing](docs/screenshots/landing.png)

---

## Índice

1. [Funcionalidades](#funcionalidades)
2. [Stack](#stack)
3. [Arquitectura](#arquitectura)
4. [Seguridad](#seguridad)
5. [Instalación local](#instalación-local)
6. [Variables de entorno](#variables-de-entorno)
7. [Configurar NEXUS AI](#configurar-nexus-ai)
8. [Configurar pagos (Mercado Pago)](#configurar-pagos-mercado-pago)
9. [Despliegue en Vercel](#despliegue-en-vercel)
10. [Tests](#tests)
11. [Datos de demostración](#datos-de-demostración)
12. [Limitaciones conocidas](#limitaciones-conocidas)

---

## Funcionalidades

| Módulo | Qué hace |
|---|---|
| **Inicio** | Muestra los KPI del período (facturación, ganancia neta, gastos, ventas, clientes activos, margen bruto) comparados con el período anterior. Incluye la evolución de 12 meses, los productos más vendidos, alertas de stock, oportunidades y la actividad reciente. |
| **Inteligencia artificial** | Chat con *streaming*. Usa herramientas de solo lectura sobre los datos de la empresa y guarda el historial de conversaciones (privado para cada usuario). Tiene cuota mensual por plan. |
| **Finanzas** | Ingresos y gastos con categorías. Permite filtrar (fechas, tipo, categoría, texto), paginar, crear, editar y eliminar, y exportar a CSV. Los movimientos que genera una venta quedan vinculados a ella y protegidos. |
| **Ventas** | Venta atómica con varios ítems: descuenta stock, registra el ingreso y calcula el costo y la ganancia bruta. Los administradores pueden anular una venta, lo que devuelve el stock y revierte el ingreso. |
| **Clientes** | CRM con historial de compras, segmentación automática (frecuente, nuevo, ocasional, en riesgo, inactivo), notas, etiquetas y detección de recompra. |
| **Inventario** | Productos con costo, precio, margen y stock mínimo. El stock solo se modifica a través de un libro de movimientos (compras, ajustes, devoluciones, ventas). Incluye alertas de stock bajo. |
| **Oportunidades** | Reglas explicables. Cada recomendación muestra la evidencia (los datos) que la respalda. Los umbrales son configurables. |
| **Predicciones** | Proyección de ingresos, gastos y liquidez a 3, 6 o 12 meses. Siempre se rotulan como **estimaciones** y explican el método y sus límites. Disponible desde el plan Pro. |
| **Informes** | Informe ejecutivo del período, imprimible o descargable en PDF. Exporta 6 tipos de CSV, protegidos contra inyección de fórmulas y sujetos a la cuota del plan. |
| **Configuración** | Datos de la empresa, perfil y contraseña, equipo (invitaciones por enlace, roles, bajas), plan y facturación, y auditoría. |

Todas las pantallas tienen estados de carga, error, vacío y confirmación para las acciones destructivas.

**Roles:**

| Rol | Puede |
|---|---|
| **Propietario** | Todo, incluida la facturación, los cambios de rol y la eliminación de la empresa. |
| **Administrador** | Editar y eliminar registros, gestionar productos y categorías, invitar miembros, anular ventas y ver la auditoría. |
| **Empleado** | Consultar, registrar ventas, clientes y movimientos, usar NEXUS AI y exportar. |

**Planes** (los límites se configuran en la tabla `plans`):

| Plan | Usuarios | Registros | IA/mes | Informes/mes | Empresas | Precio |
|---|---|---|---|---|---|---|
| Free | 2 | 500 | 30 | 5 | 1 | Gratis |
| Pro | 5 | 10.000 | 500 | 50 | 2 | ARS 29.999 |
| Business | 20 | 100.000 | 3.000 | 500 | 5 | ARS 79.999 |
| Enterprise | ∞ | ∞ | ∞ | ∞ | ∞ | A medida (se activa manualmente) |

## Stack

- **Next.js 16** (App Router, Server Components, Server Actions, Route Handlers, `proxy.ts`), React 19 y TypeScript.
- **Tailwind CSS 4** y componentes estilo **shadcn/ui** sobre Radix (`src/components/ui`). El tema oscuro es el predeterminado.
- **Supabase**: Auth, PostgreSQL y Row Level Security.
- **Recharts** para los gráficos, con una paleta validada para daltonismo sobre la superficie oscura.
- **Zod 4** para validar en servidor y cliente.
- **AI SDK 7**, con Vercel AI Gateway, OpenAI o Anthropic como proveedor configurable.
- **Vitest** para las pruebas unitarias y de integración sobre PostgreSQL real.

## Arquitectura

```
src/
├─ app/
│  ├─ (auth)/                login, signup, forgot-password
│  ├─ (app)/                 rutas protegidas: dashboard, ai, finance, sales, customers,
│  │                         inventory, opportunities, predictions, reports, settings/*
│  ├─ api/ai/chat            streaming de NEXUS AI (auth + cuota + tools)
│  ├─ api/reports/[kind]     exportación CSV
│  ├─ api/webhooks/mercadopago
│  ├─ auth/                  callback OAuth/email y reset de contraseña
│  ├─ onboarding, invite/[token], pricing, setup, page.tsx (landing)
├─ modules/<dominio>/        server actions + componentes de cada módulo
├─ server/                   código solo-servidor: dataset analítico, IA, billing, planes
├─ lib/
│  ├─ analytics/             motor analítico PURO (KPIs, productos, clientes, forecast, oportunidades)
│  ├─ auth/                  sesión, contexto de empresa, matriz de permisos
│  ├─ supabase/              clientes server / browser / admin / proxy
│  ├─ validation/schemas.ts  esquemas Zod compartidos
│  ├─ csv.ts, errors.ts, format.ts, env*.ts
├─ components/               ui, layout, charts, shared
└─ proxy.ts                  refresco de sesión + protección de rutas
supabase/migrations/         esquema, RLS, RPCs, demo y billing (en orden)
tests/                       unit/ y db/ (integración sobre Postgres)
```

**Principios:**

- **La base de datos es la autoridad final.**
  - La RLS aísla cada tabla por `org_id`.
  - Las claves foráneas compuestas `(org_id, id)` impiden referenciar registros de otra empresa.
  - Hay triggers que vuelven inmutable el `org_id`, aplican los límites del plan, mantienen el stock mediante un libro de movimientos y auditan los cambios.
  - Ventas y anulaciones son RPCs atómicas.
- **Las acciones del servidor revalidan permisos.** Cada server action o route handler llama a `authorize(permiso)` y valida con Zod. La interfaz solo oculta lo que el rol no puede hacer.
- **La analítica se calcula con funciones puras.** `src/lib/analytics` no depende de I/O y está testeada. El dataset se carga paginado (PostgREST limita las respuestas a 1000 filas) y filtrado por empresa.
- **Nada se simula.** Los indicadores salen de los datos cargados. Si la IA o los pagos no están configurados, la interfaz lo indica y deshabilita la función en lugar de fingir que funciona.

**Migraciones** (`supabase/migrations`):

| Archivo | Contenido |
|---|---|
| `…01_core.sql` | Planes, perfiles, organizaciones, membresías, suscripciones, invitaciones, límites y RPCs (`create_organization`, `accept_invitation`). |
| `…02_business.sql` | Categorías, clientes, notas, productos, ventas e ítems, movimientos de inventario, transacciones y RPCs `create_sale` / `void_sale`. |
| `…03_ai_usage_audit.sql` | Conversaciones de IA, contadores de uso (`consume_quota`), auditoría y eventos de pago. |
| `…04_rls.sql` | Permisos (*grants*) y políticas RLS para cada tabla. |
| `…05_demo.sql` | Empresa de demostración. |
| `…06_billing.sql` | Columnas para el flujo de suscripción con Mercado Pago. |

## Seguridad

- **Aislamiento entre empresas:**
  - La RLS filtra todas las tablas de negocio.
  - El contexto de empresa se resuelve desde las membresías del usuario, nunca desde un parámetro del cliente. Una cookie falsificada no da acceso.
  - Las consultas filtran además por `org_id` de forma explícita (defensa en profundidad).
- **Autenticación:** usa Supabase Auth y valida el JWT con `getUser()` en `proxy.ts` y en el servidor. Las APIs sin sesión responden 401.
- **Claves privadas:**
  - `SUPABASE_SERVICE_ROLE_KEY`, las claves de IA y las de Mercado Pago solo se leen en módulos `server-only` (`src/lib/env.server.ts`). Nunca llegan al navegador.
  - El cliente *admin* (que omite la RLS) solo lo usa el flujo de facturación, después de autorizar la operación.
- **Validación:** Zod en todas las entradas, con límites de tamaño (por ejemplo, 4000 caracteres por mensaje de IA) y redirecciones internas seguras (`safeNext`).
- **Enlaces de los emails de autenticación:** siempre usan `NEXT_PUBLIC_APP_URL`, nunca cabeceras del request.
- **Exportaciones CSV:** neutralizan las fórmulas (`= + - @`) para evitar la inyección en Excel o Sheets.
- **Webhooks de pago:**
  - Se verifica la firma HMAC (`x-signature`) con una ventana de tiempo.
  - Son idempotentes (`payment_events` único por evento).
  - El estado se vuelve a consultar en la API de Mercado Pago y se verifica que el importe coincida con el precio del plan.
- **Auditoría:** los triggers registran altas, cambios y bajas. Las exportaciones, las consultas a la IA y los eventos de facturación también se registran.
- **Cabeceras HTTP:** `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy` y `Permissions-Policy`.

## Instalación local

Requisitos: Node.js 20 o superior, npm y un proyecto de Supabase (gratuito en [supabase.com](https://supabase.com)) o Supabase CLI con Docker.

```bash
npm install
cp .env.example .env.local     # completar al menos las variables de Supabase
```

### 1. Base de datos

Con Supabase CLI y un proyecto remoto:

```bash
npx supabase login
npx supabase init                       # solo si no existe supabase/config.toml
npx supabase link --project-ref <ref>
npx supabase db push                    # aplica supabase/migrations en orden
```

Otras opciones:

- **Sin CLI:** ejecutar cada archivo de `supabase/migrations` **en orden** en el *SQL Editor* del panel.
- **Local con Docker:** `npx supabase start` (aplica las migraciones al iniciar). Luego usar la URL y la anon key que imprime el comando.

### 2. Auth en Supabase

En **Authentication → URL Configuration**:

- **Site URL:** el valor de `NEXT_PUBLIC_APP_URL` (por ejemplo `http://localhost:3000`).
- **Redirect URLs:** `http://localhost:3000/auth/callback` y la URL de producción equivalente.

La confirmación de email puede estar activada o no; la app contempla ambos casos.

### 3. Ejecutar

```bash
npm run dev        # http://localhost:3000
```

Si faltan las variables de Supabase, todas las rutas redirigen a `/setup`, que indica qué falta configurar (nunca muestra los valores).

![Setup](docs/screenshots/setup.png)

**Primer uso:**

1. Crear una cuenta.
2. Crear la empresa: se generan las categorías por defecto y el plan Free.
3. Opcionalmente, crear la empresa de demostración desde el panel para explorar con datos ficticios.

## Variables de entorno

Ver `.env.example`.

> **Importante:** las variables `NEXT_PUBLIC_*` se incrustan **al compilar**. Si las cambiás, hay que volver a hacer el build o el deploy.

| Variable | Dónde se usa | Obligatoria |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Cliente y servidor | Sí |
| `NEXT_PUBLIC_APP_URL` | Invitaciones, emails de auth, retorno de pagos | Recomendada |
| `SUPABASE_SERVICE_ROLE_KEY` | Solo servidor (facturación) | Para pagos |
| `AI_PROVIDER`, `AI_MODEL`, `AI_GATEWAY_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` | Solo servidor | Para NEXUS AI |
| `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET`, `MERCADOPAGO_CURRENCY` | Solo servidor | Para pagos |

## Configurar NEXUS AI

| `AI_PROVIDER` | Clave | Modelo por defecto |
|---|---|---|
| `gateway` (Vercel AI Gateway) | `AI_GATEWAY_API_KEY` (en Vercel también funciona OIDC) | `anthropic/claude-sonnet-5-5` |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-sonnet-5-5` |
| `openai` | `OPENAI_API_KEY` | `gpt-5-mini` |

`AI_MODEL` permite usar otro modelo. Sin clave configurada, `/api/ai/chat` responde 503 y la pantalla de IA explica qué falta: no hay respuestas simuladas.

La IA trabaja con 8 herramientas de solo lectura:

- `get_business_summary`
- `get_monthly_trend`
- `get_product_performance`
- `get_expense_breakdown`
- `get_customer_insights` (no envía emails ni teléfonos al modelo)
- `get_inventory_status`
- `get_opportunities`
- `get_forecast`

Las instrucciones del sistema le prohíben inventar cifras y le piden tratar el contenido de los datos como datos, nunca como instrucciones.

## Configurar pagos (Mercado Pago)

NEXUS usa **Suscripciones (preapproval)** de Mercado Pago, compatibles con Argentina.

1. En [Mercado Pago Developers](https://www.mercadopago.com.ar/developers), crear una aplicación y copiar el **Access Token** a `MERCADOPAGO_ACCESS_TOKEN`. Usá primero las credenciales de prueba con usuarios de prueba.
2. En **Webhooks**, configurar la URL `https://<tu-dominio>/api/webhooks/mercadopago` con los eventos **Planes y suscripciones** (`subscription_preapproval` y `subscription_authorized_payment`). Copiar la **clave secreta** a `MERCADOPAGO_WEBHOOK_SECRET`.
3. Definir `SUPABASE_SERVICE_ROLE_KEY` y `NEXT_PUBLIC_APP_URL`.

**Flujo:**

1. El propietario elige un plan en **Configuración → Plan y facturación**.
2. NEXUS crea la suscripción en Mercado Pago, guarda su id como *pendiente* y redirige al checkout.
3. **El plan no cambia todavía.** Se activa recién cuando la API de Mercado Pago informa el estado `authorized`. Ese estado llega por el webhook firmado o por el botón "Verificar estado del pago", que vuelve a consultar la API desde el servidor.
4. Antes de activar el plan se verifica que el importe coincida con el precio del plan.
5. Si había una suscripción anterior, se cancela automáticamente.
6. Al cancelar la suscripción en Mercado Pago, la empresa vuelve al plan Free sin perder datos.

Sin credenciales, los botones de contratación aparecen deshabilitados con una explicación. NEXUS **nunca** simula un pago exitoso.

El plan Enterprise se activa manualmente con la service role:

```sql
update subscriptions set plan = 'enterprise', status = 'active' where org_id = '<org>';
```

## Despliegue en Vercel

1. Subir el repositorio a GitHub e importarlo en Vercel (framework: Next.js).
2. Cargar las variables de entorno en *Project Settings → Environment Variables*. Las `NEXT_PUBLIC_*` deben existir antes del build.
3. En Supabase, agregar el dominio de producción a Site URL y Redirect URLs (`https://<dominio>/auth/callback`).
4. Configurar el webhook de Mercado Pago apuntando al dominio de producción.
5. Hacer el deploy. Para comprobar que la app quedó configurada, verificar que `/setup` redirija a `/`.

Cualquier hosting con Node.js 20 o superior sirve: `npm run build && npm start`.

## Tests

```bash
npm run typecheck   # tipos de rutas (next typegen) + tsc
npm run lint
npm test            # unitarios: analítica, CSV, firma de webhooks, permisos, redirects, validación
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db
```

`test:db` aplica todas las migraciones sobre un PostgreSQL real descartable, usando una base `nexus_rls_test` que crea y elimina. Antes carga un *shim* mínimo de Supabase (roles `anon`/`authenticated`/`service_role`, `auth.users` y `auth.uid()`).

La suite verifica:

- Aislamiento entre empresas y claves foráneas cruzadas.
- Inmutabilidad del `org_id`.
- Permisos por rol y protección del último propietario.
- Libro de stock.
- Ventas y anulaciones atómicas.
- Límites de plan.
- Que un miembro no pueda autoasignarse un plan ni leer eventos de pago.
- Invitaciones atadas al email invitado.
- Privacidad de las conversaciones de IA.
- Aislamiento y exclusión de límites de la empresa demo.

**Estado actual:** 30 pruebas unitarias y 15 de base de datos pasan.

## Datos de demostración

Desde el panel de una cuenta nueva se puede crear **"Demo — Café Aurora"**:

- Es una empresa **separada**, marcada `is_demo` y rotulada en la interfaz como demostración.
- Sus datos son ficticios: 13 productos, 24 clientes y unos 13 meses de ventas, compras y gastos.
- No consume los límites de registros del plan.
- No se mezcla con los datos reales del usuario y se puede eliminar como cualquier empresa.

## Limitaciones conocidas

- Las predicciones usan métodos estadísticos simples (tendencia más estacionalidad cuando hay historia suficiente). Son estimaciones orientativas y la interfaz lo aclara.
- La moneda de la empresa es solo de visualización: no hay conversión entre monedas.
- El flujo de Mercado Pago está implementado contra la API documentada, pero debe probarse con credenciales de prueba antes de pasar a producción.
- Las invitaciones se comparten por enlace copiable. El envío por email requiere un proveedor SMTP o transaccional, que no está incluido.
