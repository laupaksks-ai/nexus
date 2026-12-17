#!/usr/bin/env bash
# Pruebas de punta a punta: levanta un Supabase mínimo en Docker (Postgres +
# GoTrue + PostgREST), aplica supabase/instalar-todo.sql, compila la app
# apuntando a ese entorno y corre Playwright. Uso: npm run e2e [-- args]
#   E2E_KEEP=1  deja los contenedores levantados al terminar.
set -euo pipefail
cd "$(dirname "$0")/.."

JWT_SECRET="super-secret-jwt-token-with-at-least-32-characters-long"
NET=kn-e2e
PG_IMAGE=supabase/postgres:15.8.1.060
AUTH_IMAGE=supabase/gotrue:v2.170.0
REST_IMAGE=postgrest/postgrest:v12.2.3

down() { docker rm -f kn-e2e-db kn-e2e-auth kn-e2e-rest >/dev/null 2>&1 || true; }
if [ "${1:-}" = "down" ]; then down; exit 0; fi

down
docker network create "$NET" >/dev/null 2>&1 || true
docker run -d --name kn-e2e-db --network "$NET" -p 54322:5432 -e POSTGRES_PASSWORD=postgres "$PG_IMAGE" >/dev/null
until docker exec kn-e2e-db pg_isready -U postgres -h localhost >/dev/null 2>&1; do sleep 1; done
sleep 3
export PGPASSWORD=postgres
until psql -h localhost -p 54322 -U supabase_admin -d postgres -qc "select 1" >/dev/null 2>&1; do sleep 1; done
psql -h localhost -p 54322 -U supabase_admin -d postgres -qc "alter role authenticator with password 'postgres'; alter role supabase_auth_admin with password 'postgres';"

docker run -d --name kn-e2e-auth --network "$NET" -p 9999:9999 \
  -e GOTRUE_API_HOST=0.0.0.0 -e PORT=9999 -e API_EXTERNAL_URL=http://localhost:54321/auth/v1 \
  -e GOTRUE_DB_DRIVER=postgres -e "GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:postgres@kn-e2e-db:5432/postgres" \
  -e GOTRUE_SITE_URL=http://localhost:3000 -e "GOTRUE_URI_ALLOW_LIST=http://localhost:3000/**" \
  -e GOTRUE_JWT_SECRET="$JWT_SECRET" -e GOTRUE_JWT_EXP=3600 -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role \
  -e GOTRUE_DISABLE_SIGNUP=false -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true \
  -e GOTRUE_SMTP_ADMIN_EMAIL=admin@example.test -e GOTRUE_SMTP_HOST=localhost -e GOTRUE_SMTP_PORT=2500 \
  -e GOTRUE_RATE_LIMIT_EMAIL_SENT=10000 -e GOTRUE_RATE_LIMIT_TOKEN_REFRESH=10000 -e GOTRUE_RATE_LIMIT_VERIFY=10000 \
  "$AUTH_IMAGE" >/dev/null
until curl -sf localhost:9999/health >/dev/null; do sleep 1; done
# GoTrue crea el esquema auth; recién entonces van las migraciones de la app.
psql -h localhost -p 54322 -U postgres -d postgres -q -v ON_ERROR_STOP=1 -f supabase/instalar-todo.sql >/dev/null

docker run -d --name kn-e2e-rest --network "$NET" -p 3001:3000 \
  -e "PGRST_DB_URI=postgres://authenticator:postgres@kn-e2e-db:5432/postgres" -e PGRST_DB_SCHEMAS=public \
  -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET="$JWT_SECRET" -e PGRST_DB_USE_LEGACY_GUCS=false \
  "$REST_IMAGE" >/dev/null
until curl -sf localhost:3001/ >/dev/null; do sleep 1; done

export NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY="$(node e2e/print-anon-key.ts)"
export NEXT_PUBLIC_SUPABASE_ANON_KEY
export NEXT_PUBLIC_APP_URL=http://localhost:3000
npx next build >/dev/null

status=0
npx playwright test "$@" || status=$?
[ -n "${E2E_KEEP:-}" ] || down
exit $status
