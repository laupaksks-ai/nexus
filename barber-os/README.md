# BARBER OS

> Tu barbería. Un sistema. Más crecimiento.

SaaS vertical multi-tenant para barberías (Argentina → Latinoamérica). Next.js 16 · React 19 · TypeScript · Tailwind 4 · Supabase (Postgres + RLS + Auth).

- Arquitectura, esquema, riesgos, fases y plan de pruebas: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- Estado actual: [`PROJECT_STATUS.md`](PROJECT_STATUS.md)

> Este directorio es una aplicación independiente dentro del repositorio `nexus` (que también contiene VETGUARD en la raíz). Todos los comandos se ejecutan desde `barber-os/`.

## Requisitos

- Node.js 22+
- Un proyecto de Supabase (Postgres 15+)
- PostgreSQL 15+ local solo para correr los tests de base de datos

## Instalación local

```bash
cd barber-os
npm install
cp .env.example .env.local   # completar NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY
npm run dev                  # http://localhost:3000
```

Sin las variables de Supabase, la app muestra `/setup` con lo que falta configurar.

## Base de datos

Las migraciones versionadas están en `supabase/migrations/` y se aplican en orden:

```bash
supabase link --project-ref <ref>
supabase db push
```

(Alternativa: pegarlas en orden en el SQL Editor de Supabase.)

En Supabase → Authentication → URL Configuration, agregar `<NEXT_PUBLIC_APP_URL>/auth/callback` a las URLs de redirección.

**Super Admin**: se designa solo por SQL (nunca desde la app):

```sql
insert into public.platform_admins (user_id) select id from auth.users where email = 'vos@tudominio.com';
```

**Datos de demostración**: desde el onboarding, “Explorar con datos de demostración” crea una barbería separada, marcada `is_demo` y con datos ficticios (función `create_demo_tenant`). Nunca se mezcla con datos reales.

## Tests

```bash
npm test                      # unitarios
npm run typecheck && npm run lint
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db
```

Los tests de base crean y borran su propia base (`barber_os_test`), aplican un *shim* mínimo de Supabase (`tests/db/supabase-shim.sql`) y todas las migraciones, y verifican aislamiento entre barberías, permisos por rol, doble reserva concurrente, inmutabilidad y auditoría.

## Despliegue (Vercel)

1. Importar el repositorio en Vercel con **Root Directory = `barber-os`**.
2. Variables de entorno: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_URL`.
3. Aplicar las migraciones al proyecto de Supabase de producción antes del primer deploy.
4. Backups: activar *Point-in-Time Recovery* o backups diarios en Supabase (plan Pro).

## Integraciones pendientes de configuración

| Integración | Fase | Variables (ver `.env.example`) |
| --- | --- | --- |
| Mercado Pago (suscripciones + webhooks) | 4 | `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` |
| WhatsApp Business Platform (Cloud API) | 5 | `WHATSAPP_*` |
| BARBER AI | 5 | `AI_GATEWAY_API_KEY`, `AI_MONTHLY_BUDGET_USD` |
| Correo transaccional | 2–4 | `EMAIL_PROVIDER_API_KEY`, `EMAIL_FROM` |

Ninguna clave secreta se guarda en el repositorio.
