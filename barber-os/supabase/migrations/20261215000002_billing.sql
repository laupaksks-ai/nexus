-- =============================================================================
-- BARBER OS — 0002 Planes, suscripciones y alta de barberías
-- =============================================================================
-- Los precios son DATOS administrables por el Super Admin (no constantes del
-- código). Los valores iniciales son de referencia.
-- Las suscripciones solo las modifica la plataforma (Super Admin o webhooks con
-- service_role, fase 4). Un tenant nunca puede activarse a sí mismo.
-- =============================================================================

create type public.subscription_status as enum ('trial', 'active', 'past_due', 'suspended', 'cancelled');

create table public.plans (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[a-z0-9_]{2,30}$'),
  name        text not null check (char_length(name) between 2 and 40),
  description text check (char_length(description) <= 300),
  price       numeric(12,2) not null check (price >= 0),
  currency    text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  billing_interval text not null default 'month' check (billing_interval in ('month', 'year')),
  trial_days  integer not null default 14 check (trial_days between 0 and 90),
  features    jsonb not null default '[]'::jsonb check (jsonb_typeof(features) = 'array'),
  limits      jsonb not null default '{}'::jsonb check (jsonb_typeof(limits) = 'object'),
  is_default  boolean not null default false,
  active      boolean not null default true,
  sort_order  smallint not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index plans_single_default on public.plans (is_default) where is_default;

create trigger plans_updated_at before update on public.plans
  for each row execute function public.set_updated_at();

insert into public.plans (code, name, description, price, trial_days, features, limits, is_default, sort_order) values
  ('start', 'Start', 'Agenda, reservas online, clientes y caja para barberías que arrancan.', 14900, 14,
   '["Reservas online 24/7", "Agenda por barbero", "Clientes (CRM)", "Caja diaria"]',
   '{"max_employees": 3, "whatsapp": false, "ai": false}', true, 1),
  ('pro', 'Pro', 'Gestión completa: finanzas, comisiones, inventario y crecimiento.', 29900, 14,
   '["Todo Start", "Comisiones automáticas", "Inventario", "Promociones y fidelización", "Recordatorios por WhatsApp"]',
   '{"max_employees": 15, "whatsapp": true, "ai": false}', false, 2),
  ('ai', 'AI', 'BARBER AI: recepcionista virtual, análisis y recomendaciones.', 49900, 14,
   '["Todo Pro", "BARBER AI recepcionista", "Análisis de facturación con IA", "Resúmenes semanales"]',
   '{"max_employees": 50, "whatsapp": true, "ai": true}', false, 3);

create table public.subscriptions (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null unique references public.tenants (id) on delete cascade,
  plan_id     uuid not null references public.plans (id),
  status      public.subscription_status not null default 'trial',
  trial_ends_at        timestamptz,
  current_period_start timestamptz,
  current_period_end   timestamptz,
  cancel_at_period_end boolean not null default false,
  cancelled_at         timestamptz,
  suspended_at         timestamptz,
  provider    text check (provider in ('mercadopago')),
  provider_subscription_id text unique,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index subscriptions_status_idx on public.subscriptions (status);

create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();
create trigger subscriptions_tenant_immutable before update on public.subscriptions
  for each row execute function public.forbid_tenant_change();

-- Estado de acceso visible para cualquier miembro (para avisos de prueba/deuda),
-- sin exponer los datos de facturación.
create or replace function public.tenant_access_status(p_tenant uuid)
returns table (status public.subscription_status, plan_code text, plan_name text, trial_ends_at timestamptz, current_period_end timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.status, p.code, p.name, s.trial_ends_at, s.current_period_end
  from public.subscriptions s join public.plans p on p.id = s.plan_id
  where s.tenant_id = p_tenant and (public.is_member(p_tenant) or public.is_platform_admin());
$$;

-- ---------------------------------------------------------------------------
-- Alta de una barbería: tenant + owner + suscripción de prueba (+ ficha de
-- barbero del dueño, opcional). Todo en una transacción.
-- ---------------------------------------------------------------------------
create or replace function public.create_tenant(
  p_name text,
  p_slug text,
  p_phone text default null,
  p_address text default null,
  p_city text default null,
  p_timezone text default 'America/Argentina/Buenos_Aires',
  p_owner_is_barber boolean default true
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_tenant uuid;
  v_plan public.plans%rowtype;
  v_name text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if (select count(*) from public.tenants where created_by = v_uid and not is_demo) >= 5 then
    raise exception 'tenant_limit' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.tenants where slug = lower(p_slug)) then
    raise exception 'slug_taken' using errcode = 'P0001';
  end if;
  perform now() at time zone p_timezone; -- valida la zona horaria

  insert into public.tenants (name, slug, phone, address, city, timezone, created_by)
  values (trim(p_name), lower(p_slug), nullif(p_phone, ''), nullif(trim(p_address), ''), nullif(trim(p_city), ''), p_timezone, v_uid)
  returning id into v_tenant;

  insert into public.memberships (tenant_id, user_id, role) values (v_tenant, v_uid, 'owner');

  select * into v_plan from public.plans where is_default and active limit 1;
  if not found then raise exception 'no_default_plan' using errcode = 'P0001'; end if;
  insert into public.subscriptions (tenant_id, plan_id, status, trial_ends_at)
  values (v_tenant, v_plan.id, 'trial', now() + make_interval(days => v_plan.trial_days));

  if p_owner_is_barber then
    select coalesce(full_name, split_part(email, '@', 1)) into v_name from public.profiles where id = v_uid;
    insert into public.employees (tenant_id, user_id, display_name)
    values (v_tenant, v_uid, coalesce(nullif(v_name, ''), 'Dueño'));
  end if;

  return v_tenant;
end;
$$;
