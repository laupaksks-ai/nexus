-- KIOSKO NEXUS · instalación completa (generado con npm run db:bundle; no editar a mano)
-- Pegar entero en Supabase → SQL Editor → Run, en un proyecto nuevo.

-- ===== 20261217000001_core.sql =====
-- =============================================================================
-- KIOSKO NEXUS — 0001 Núcleo: perfiles, comercios (empresas), membresías,
-- roles, permisos configurables, invitaciones, contadores y auditoría.
-- =============================================================================
-- Modelo de seguridad (SaaS multiempresa)
--   * Cada fila de negocio lleva org_id (el comercio). RLS en todas las tablas.
--   * Roles: admin (Administrador), manager (Encargado), employee (Empleado).
--   * Los permisos de cada rol son configurables por comercio (role_permissions).
--     El Administrador siempre tiene todos los permisos.
--   * Las operaciones críticas (ventas, stock, caja, finanzas) NO se escriben
--     directamente en las tablas: pasan por funciones transaccionales
--     SECURITY DEFINER que validan permisos y mantienen la consistencia.
-- =============================================================================

create extension if not exists pgcrypto;

create type public.app_role as enum ('admin', 'manager', 'employee');

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Perfiles (1:1 con auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text check (char_length(full_name) <= 120),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, nullif(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Comercios (organizaciones / empresas del SaaS)
-- ---------------------------------------------------------------------------
create table public.organizations (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null check (char_length(name) between 2 and 80),
  slug                  text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])$'),
  legal_name            text check (char_length(legal_name) <= 120),
  tax_id                text check (char_length(tax_id) <= 20),          -- CUIT (dato informativo)
  address               text check (char_length(address) <= 200),
  phone                 text check (char_length(phone) <= 40),
  timezone              text not null default 'America/Argentina/Cordoba',
  currency              text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  receipt_footer        text check (char_length(receipt_footer) <= 300),
  -- Reglas de negocio configurables
  allow_negative_stock  boolean not null default false,
  expiry_warning_days   integer not null default 15 check (expiry_warning_days between 1 and 365),
  no_movement_days      integer not null default 30 check (no_movement_days between 7 and 365),
  credit_due_days       integer not null default 30 check (credit_due_days between 1 and 365),
  expense_alert_amount  numeric(14,2) check (expense_alert_amount is null or expense_alert_amount > 0),
  cash_diff_tolerance   numeric(14,2) not null default 0 check (cash_diff_tolerance >= 0),
  created_by            uuid references auth.users (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create trigger organizations_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();

create table public.memberships (
  org_id      uuid not null references public.organizations (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.app_role not null default 'employee',
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

-- ---------------------------------------------------------------------------
-- Permisos configurables por rol y comercio
-- ---------------------------------------------------------------------------
-- Catálogo de permisos (fuente única; la app lo refleja en src/lib/auth/permissions.ts).
create table public.permissions (
  key          text primary key,
  label        text not null,
  module       text not null,
  sort_order   integer not null default 0
);

insert into public.permissions (key, label, module, sort_order) values
  ('dashboard:view',     'Ver el dashboard y los indicadores',            'Dashboard',     10),
  ('pos:sell',           'Registrar ventas en el punto de venta',         'Ventas',        20),
  ('pos:discount',       'Aplicar descuentos',                            'Ventas',        21),
  ('sales:view_all',     'Ver todas las ventas (no solo las propias)',    'Ventas',        22),
  ('sales:cancel',       'Anular ventas',                                 'Ventas',        23),
  ('products:view',      'Consultar productos y precios',                 'Productos',     30),
  ('products:manage',    'Crear, editar e importar productos',            'Productos',     31),
  ('products:view_cost', 'Ver costos y márgenes',                         'Productos',     32),
  ('inventory:adjust',   'Ajustar stock, registrar pérdidas e ingresos',  'Inventario',    40),
  ('cash:operate',       'Abrir, operar y cerrar la caja',                'Caja',          50),
  ('cash:history',       'Ver el historial de cierres de caja',           'Caja',          51),
  ('purchases:manage',   'Registrar compras y pagos a proveedores',       'Compras',       60),
  ('suppliers:manage',   'Administrar proveedores',                       'Compras',       61),
  ('customers:manage',   'Administrar clientes',                          'Clientes',      70),
  ('credit:sell',        'Vender fiado (cuenta corriente)',               'Clientes',      71),
  ('credit:collect',     'Cobrar fiados',                                 'Clientes',      72),
  ('finance:view',       'Ver finanzas y resultados',                     'Finanzas',      80),
  ('finance:manage',     'Registrar ingresos y egresos',                  'Finanzas',      81),
  ('stats:view',         'Ver estadísticas y analíticas',                 'Inteligencia',  90),
  ('ai:use',             'Usar NEXUS AI',                                 'Inteligencia',  91),
  ('settings:manage',    'Configurar el comercio y los medios de pago',   'Administración',100),
  ('audit:view',         'Ver la auditoría',                              'Administración',102);
-- Usuarios, roles y permisos: exclusivo del Administrador (no es delegable,
-- así nadie puede otorgarse a sí mismo más permisos).

create table public.role_permissions (
  org_id      uuid not null references public.organizations (id) on delete cascade,
  role        public.app_role not null check (role <> 'admin'),
  permission  text not null references public.permissions (key) on delete cascade,
  primary key (org_id, role, permission)
);

-- Permisos por defecto de cada rol al crear un comercio.
create or replace function public.default_role_permissions()
returns table (role public.app_role, permission text)
language sql
immutable
set search_path = ''
as $$
  select 'manager'::public.app_role, p from unnest(array[
    'dashboard:view','pos:sell','pos:discount','sales:view_all','sales:cancel',
    'products:view','products:manage','products:view_cost','inventory:adjust',
    'cash:operate','cash:history','purchases:manage','suppliers:manage',
    'customers:manage','credit:sell','credit:collect','finance:view','stats:view','ai:use'
  ]) p
  union all
  select 'employee'::public.app_role, p from unnest(array[
    'pos:sell','products:view','cash:operate','customers:manage','credit:sell','credit:collect'
  ]) p;
$$;

-- ---------------------------------------------------------------------------
-- Contadores por comercio (números de venta, comprobantes, códigos)
-- ---------------------------------------------------------------------------
create table public.org_counters (
  org_id  uuid not null references public.organizations (id) on delete cascade,
  key     text not null,
  value   bigint not null default 0,
  primary key (org_id, key)
);

create or replace function public.next_counter(p_org uuid, p_key text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v bigint;
begin
  insert into public.org_counters (org_id, key, value) values (p_org, p_key, 1)
  on conflict (org_id, key) do update set value = public.org_counters.value + 1
  returning value into v;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Helpers de autorización (SECURITY DEFINER: evitan recursión de RLS)
-- ---------------------------------------------------------------------------
create or replace function public.is_org_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid() and m.active
  );
$$;

create or replace function public.has_org_role(p_org uuid, p_roles public.app_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid() and m.active and m.role = any (p_roles)
  );
$$;

-- El Administrador tiene todos los permisos; los demás roles, los configurados.
create or replace function public.has_permission(p_org uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid() and m.active
      and (
        m.role = 'admin'
        or exists (
          select 1 from public.role_permissions rp
          where rp.org_id = m.org_id and rp.role = m.role and rp.permission = p_permission
        )
      )
  );
$$;

-- Lanza 'forbidden' si el usuario no tiene el permiso (para usar en RPCs).
create or replace function public.require_permission(p_org uuid, p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not public.has_permission(p_org, p_permission) then
    raise exception 'forbidden: %', p_permission using errcode = '42501';
  end if;
end;
$$;

create or replace function public.shares_org_with(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships a
    join public.memberships b on a.org_id = b.org_id
    where a.user_id = auth.uid() and b.user_id = p_user
  );
$$;

-- Fecha local del comercio (los cierres diarios y reportes usan la zona del comercio).
create or replace function public.org_local_date(p_org uuid, p_ts timestamptz)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (p_ts at time zone coalesce((select timezone from public.organizations where id = p_org), 'America/Argentina/Cordoba'))::date;
$$;

-- ---------------------------------------------------------------------------
-- Invitaciones
-- ---------------------------------------------------------------------------
create table public.invitations (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  email        text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role         public.app_role not null default 'employee',
  token        uuid not null unique default gen_random_uuid(),
  invited_by   uuid references auth.users (id) on delete set null default auth.uid(),
  expires_at   timestamptz not null default now() + interval '7 days',
  accepted_at  timestamptz,
  created_at   timestamptz not null default now()
);
create unique index invitations_pending_unique on public.invitations (org_id, lower(email)) where accepted_at is null;

-- Nunca dejar un comercio sin administrador activo.
create or replace function public.protect_last_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admins integer;
begin
  if old.role = 'admin' and old.active and (tg_op = 'DELETE' or new.role <> 'admin' or not new.active) then
    if not exists (select 1 from public.organizations where id = old.org_id) then
      return coalesce(new, old); -- el comercio se está eliminando (cascade)
    end if;
    select count(*) into v_admins from public.memberships
      where org_id = old.org_id and role = 'admin' and active and user_id <> old.user_id;
    if v_admins = 0 then
      raise exception 'last_admin' using errcode = 'P0001';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger memberships_protect_admin before update or delete on public.memberships
  for each row execute function public.protect_last_admin();

create or replace function public.accept_invitation(p_token uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user  uuid := auth.uid();
  v_email text;
  v_inv   public.invitations;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select email into v_email from auth.users where id = v_user;

  select * into v_inv from public.invitations where token = p_token for update;
  if not found or v_inv.accepted_at is not null or v_inv.expires_at < now() then
    raise exception 'invitation_invalid' using errcode = 'P0001';
  end if;
  if lower(v_inv.email) <> lower(coalesce(v_email, '')) then
    raise exception 'invitation_email_mismatch' using errcode = 'P0001';
  end if;

  insert into public.memberships (org_id, user_id, role)
  values (v_inv.org_id, v_user, v_inv.role)
  on conflict (org_id, user_id) do update set role = excluded.role, active = true;

  update public.invitations set accepted_at = now() where id = v_inv.id;
  return v_inv.org_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Auditoría: quién hizo qué y cuándo
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references public.organizations (id) on delete cascade,
  actor_id    uuid references auth.users (id) on delete set null,
  action      text not null,               -- insert | update | delete | evento de negocio (sale.create, cash.close…)
  entity      text not null,               -- tabla o entidad
  entity_id   text,
  summary     text,
  old_data    jsonb,
  new_data    jsonb,
  created_at  timestamptz not null default now()
);
create index audit_logs_org_created_idx on public.audit_logs (org_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (org_id, entity, entity_id);

create or replace function public.log_event(p_org uuid, p_action text, p_entity text, p_entity_id text, p_summary text, p_data jsonb default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, summary, new_data)
  values (p_org, auth.uid(), p_action, p_entity, p_entity_id, p_summary, p_data);
$$;

-- Trigger genérico para tablas maestras (guarda el antes y el después).
create or replace function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_id  text;
begin
  if tg_op = 'DELETE' then
    v_org := (to_jsonb(old) ->> (case when tg_table_name = 'organizations' then 'id' else 'org_id' end))::uuid;
    v_id := coalesce(to_jsonb(old) ->> 'id', to_jsonb(old) ->> 'user_id');
  else
    v_org := (to_jsonb(new) ->> (case when tg_table_name = 'organizations' then 'id' else 'org_id' end))::uuid;
    v_id := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'user_id');
  end if;
  if tg_op = 'DELETE' and tg_table_name = 'organizations' then
    return old; -- el comercio desaparece junto con su auditoría
  end if;
  if not exists (select 1 from public.organizations where id = v_org) then
    return coalesce(new, old);
  end if;
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, old_data, new_data)
  values (
    v_org, auth.uid(), lower(tg_op), tg_table_name, v_id,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

create trigger organizations_audit after update on public.organizations
  for each row execute function public.audit_row();
create trigger memberships_audit after insert or update or delete on public.memberships
  for each row execute function public.audit_row();
create trigger role_permissions_audit after insert or delete on public.role_permissions
  for each row execute function public.audit_row();

-- ===== 20261217000002_catalog.sql =====
-- =============================================================================
-- KIOSKO NEXUS — 0002 Catálogo: categorías, proveedores, medios de pago,
-- productos, costos por proveedor y lotes con vencimiento.
-- =============================================================================

create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  color       text check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index categories_org_name_unique on public.categories (org_id, lower(btrim(name)));
create trigger categories_updated_at before update on public.categories for each row execute function public.set_updated_at();

create table public.suppliers (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 2 and 100),
  contact_name  text check (char_length(contact_name) <= 100),
  phone         text check (char_length(phone) <= 40),
  email         text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  address       text check (char_length(address) <= 200),
  tax_id        text check (char_length(tax_id) <= 20),
  notes         text check (char_length(notes) <= 1000),
  active        boolean not null default true,
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index suppliers_org_name_unique on public.suppliers (org_id, lower(btrim(name)));
create trigger suppliers_updated_at before update on public.suppliers for each row execute function public.set_updated_at();

-- Medios de pago configurables. kind define el comportamiento contable:
--   cash     → entra al cajón (arqueo) y admite vuelto
--   transfer / card / other → no pasa por el cajón
--   account  → fiado: genera deuda en la cuenta corriente del cliente
create table public.payment_methods (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 40),
  kind        text not null check (kind in ('cash', 'transfer', 'card', 'account', 'other')),
  active      boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);
create unique index payment_methods_org_name_unique on public.payment_methods (org_id, lower(btrim(name)));
-- Un solo medio "fiado" por comercio.
create unique index payment_methods_one_account on public.payment_methods (org_id) where kind = 'account';

create table public.products (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  code            text not null check (char_length(btrim(code)) between 1 and 40),
  barcode         text check (barcode ~ '^[0-9A-Za-z\-\.]{3,64}$'),
  name            text not null check (char_length(btrim(name)) between 2 and 120),
  category_id     uuid references public.categories (id) on delete set null,
  brand           text check (char_length(brand) <= 60),
  description     text check (char_length(description) <= 1000),
  image_url       text check (image_url is null or image_url ~ '^https://'),
  unit            text not null default 'unit' check (unit in ('unit', 'kg', 'l')),
  cost_price      numeric(14,2) not null default 0 check (cost_price >= 0),
  sale_price      numeric(14,2) not null check (sale_price >= 0),
  margin_pct      numeric generated always as (
                    case when sale_price > 0 then round((sale_price - cost_price) / sale_price * 100, 2) end
                  ) stored,
  stock           numeric(12,3) not null default 0,   -- solo cambia mediante movimientos de inventario
  min_stock       numeric(12,3) not null default 0 check (min_stock >= 0),
  supplier_id     uuid references public.suppliers (id) on delete set null,
  tracks_expiry   boolean not null default false,
  active          boolean not null default true,
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (org_id, code)
);
create unique index products_org_barcode_unique on public.products (org_id, barcode) where barcode is not null;
create index products_org_name_idx on public.products (org_id, lower(name));
create index products_org_category_idx on public.products (org_id, category_id);
create trigger products_updated_at before update on public.products for each row execute function public.set_updated_at();

-- Código interno automático (P-00001) y stock inicial siempre 0: el stock
-- inicial se carga como movimiento de inventario para que quede trazado.
create or replace function public.products_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.stock := 0;
  new.name := btrim(new.name);
  if new.code is null or btrim(new.code) = '' then
    new.code := 'P-' || lpad(public.next_counter(new.org_id, 'product')::text, 5, '0');
  else
    new.code := btrim(new.code);
  end if;
  return new;
end;
$$;
create trigger products_before_insert before insert on public.products for each row execute function public.products_before_insert();

-- org_id nunca cambia (evita mover filas a otro comercio).
create or replace function public.prevent_org_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.org_id is distinct from old.org_id then
    raise exception 'org_id_immutable' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger products_org_immutable before update on public.products for each row execute function public.prevent_org_change();
create trigger categories_org_immutable before update on public.categories for each row execute function public.prevent_org_change();
create trigger suppliers_org_immutable before update on public.suppliers for each row execute function public.prevent_org_change();
create trigger payment_methods_org_immutable before update on public.payment_methods for each row execute function public.prevent_org_change();

-- Referencias dentro del mismo comercio (una FK sola no lo garantiza).
create or replace function public.products_same_org()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.category_id is not null and not exists (select 1 from public.categories where id = new.category_id and org_id = new.org_id) then
    raise exception 'cross_org_reference' using errcode = 'P0001';
  end if;
  if new.supplier_id is not null and not exists (select 1 from public.suppliers where id = new.supplier_id and org_id = new.org_id) then
    raise exception 'cross_org_reference' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger products_same_org before insert or update of category_id, supplier_id on public.products
  for each row execute function public.products_same_org();

-- Último costo de cada producto por proveedor (comparación de precios).
create table public.product_suppliers (
  org_id         uuid not null references public.organizations (id) on delete cascade,
  product_id     uuid not null references public.products (id) on delete cascade,
  supplier_id    uuid not null references public.suppliers (id) on delete cascade,
  supplier_code  text check (char_length(supplier_code) <= 40),
  last_cost      numeric(14,2) check (last_cost >= 0),
  last_purchase_at timestamptz,
  updated_at     timestamptz not null default now(),
  primary key (product_id, supplier_id)
);
create index product_suppliers_org_idx on public.product_suppliers (org_id, supplier_id);

-- Lotes de mercadería (vencimientos). Se consumen por FEFO (primero vence, primero sale).
create table public.product_lots (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organizations (id) on delete cascade,
  product_id          uuid not null references public.products (id) on delete cascade,
  lot_code            text check (char_length(lot_code) <= 40),
  expires_on          date,
  quantity_initial    numeric(12,3) not null check (quantity_initial > 0),
  quantity_remaining  numeric(12,3) not null check (quantity_remaining >= 0),
  unit_cost           numeric(14,2) check (unit_cost >= 0),
  purchase_id         uuid,   -- FK agregada en 0007 (compras)
  created_by          uuid references auth.users (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  check (quantity_remaining <= quantity_initial)
);
create index product_lots_product_idx on public.product_lots (product_id, expires_on nulls last) where quantity_remaining > 0;
create index product_lots_expiry_idx on public.product_lots (org_id, expires_on) where quantity_remaining > 0;

create trigger categories_audit after insert or update or delete on public.categories for each row execute function public.audit_row();
create trigger suppliers_audit after insert or update or delete on public.suppliers for each row execute function public.audit_row();
create trigger payment_methods_audit after insert or update or delete on public.payment_methods for each row execute function public.audit_row();
-- El stock no se audita acá (cada cambio queda en stock_movements); solo los datos del producto.
create trigger products_audit after insert or delete or update of
  code, barcode, name, category_id, brand, description, image_url, unit, cost_price, sale_price, min_stock, supplier_id, tracks_expiry, active
  on public.products for each row execute function public.audit_row();

-- ===== 20261217000003_inventory.sql =====
-- =============================================================================
-- KIOSKO NEXUS — 0003 Inventario: movimientos de stock (libro mayor inmutable)
-- =============================================================================
-- products.stock es un saldo que SOLO cambia a través de apply_stock_movement(),
-- que en la misma transacción registra el movimiento con el saldo resultante.
-- Así cualquier diferencia se puede auditar movimiento por movimiento.
-- =============================================================================

create table public.stock_movements (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references public.organizations (id) on delete cascade,
  -- Sin cascade: un producto con historial no se borra (se desactiva).
  product_id      uuid not null references public.products (id),
  type            text not null check (type in (
                    'entry',        -- ingreso manual de mercadería / stock inicial
                    'purchase',     -- recepción de compra
                    'sale',         -- venta
                    'sale_cancel',  -- anulación de venta (reingreso)
                    'return',       -- devolución de cliente
                    'supplier_return', -- devolución al proveedor
                    'adjustment',   -- ajuste manual (+/-)
                    'count',        -- conteo físico (fija el saldo)
                    'loss',         -- pérdida / faltante
                    'breakage',     -- rotura
                    'expired'       -- vencido / descartado
                  )),
  quantity        numeric(12,3) not null check (quantity <> 0),
  stock_after     numeric(12,3) not null,
  unit_cost       numeric(14,2),
  lot_id          uuid references public.product_lots (id) on delete set null,
  reference_type  text check (reference_type in ('sale', 'purchase', 'manual')),
  reference_id    uuid,
  reason          text check (char_length(reason) <= 300),
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now()
);
create index stock_movements_product_idx on public.stock_movements (product_id, created_at desc);
create index stock_movements_org_idx on public.stock_movements (org_id, created_at desc);
create index stock_movements_ref_idx on public.stock_movements (reference_type, reference_id);

-- Inmutable: no se edita ni se borra; las correcciones son movimientos nuevos.
create or replace function public.immutable_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'immutable_record' using errcode = 'P0001';
end;
$$;
create trigger stock_movements_immutable before update or delete on public.stock_movements
  for each row when (pg_trigger_depth() = 0) execute function public.immutable_row();

-- ---------------------------------------------------------------------------
-- Núcleo interno (sin permisos de ejecución para usuarios: lo llaman las RPC)
-- ---------------------------------------------------------------------------
create or replace function public.apply_stock_movement(
  p_org        uuid,
  p_product    uuid,
  p_type       text,
  p_quantity   numeric,
  p_reason     text default null,
  p_ref_type   text default null,
  p_ref_id     uuid default null,
  p_unit_cost  numeric default null,
  p_lot_code   text default null,
  p_expires_on date default null,
  p_lot_id     uuid default null
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product   public.products;
  v_allow_neg boolean;
  v_after     numeric(12,3);
  v_lot       uuid;
  v_left      numeric(12,3);
  v_take      numeric(12,3);
  r           record;
begin
  if p_quantity is null or p_quantity = 0 then
    raise exception 'invalid_quantity' using errcode = 'P0001';
  end if;

  select * into v_product from public.products where id = p_product and org_id = p_org for update;
  if not found then
    raise exception 'product_not_found' using errcode = 'P0001';
  end if;
  select allow_negative_stock into v_allow_neg from public.organizations where id = p_org;

  v_after := v_product.stock + p_quantity;
  if v_after < 0 and not v_allow_neg then
    raise exception 'insufficient_stock: %', v_product.name
      using errcode = 'P0001', detail = format('Disponible: %s, solicitado: %s', v_product.stock, -p_quantity);
  end if;

  update public.products set stock = v_after where id = p_product;

  -- Lotes: un ingreso con vencimiento o código crea un lote; un egreso consume
  -- primero el lote indicado y después por FEFO (primero vence, primero sale).
  if p_quantity > 0 and (p_expires_on is not null or nullif(btrim(p_lot_code), '') is not null) then
    insert into public.product_lots (org_id, product_id, lot_code, expires_on, quantity_initial, quantity_remaining, unit_cost, purchase_id)
    values (p_org, p_product, nullif(btrim(p_lot_code), ''), p_expires_on, p_quantity, p_quantity, p_unit_cost,
            case when p_ref_type = 'purchase' then p_ref_id end)
    returning id into v_lot;
  elsif p_quantity < 0 then
    v_left := -p_quantity;
    for r in
      select id, quantity_remaining from public.product_lots
      where product_id = p_product and org_id = p_org and quantity_remaining > 0
      order by (id = p_lot_id) desc, expires_on nulls last, created_at
      for update
    loop
      exit when v_left <= 0;
      v_take := least(v_left, r.quantity_remaining);
      update public.product_lots set quantity_remaining = quantity_remaining - v_take where id = r.id;
      v_lot := coalesce(v_lot, r.id);
      v_left := v_left - v_take;
    end loop;
  end if;

  insert into public.stock_movements (org_id, product_id, type, quantity, stock_after, unit_cost, lot_id, reference_type, reference_id, reason)
  values (p_org, p_product, p_type, p_quantity, v_after, coalesce(p_unit_cost, v_product.cost_price), v_lot, p_ref_type, p_ref_id, nullif(btrim(p_reason), ''));

  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: movimientos manuales de inventario
--   entry / return          cantidad positiva (ingresa)
--   loss / breakage / expired / supplier_return  cantidad positiva (egresa)
--   adjustment              cantidad con signo
--   count                   cantidad = saldo contado (se registra la diferencia)
-- ---------------------------------------------------------------------------
create or replace function public.adjust_stock(
  p_org        uuid,
  p_product    uuid,
  p_type       text,
  p_quantity   numeric,
  p_reason     text default null,
  p_unit_cost  numeric default null,
  p_lot_code   text default null,
  p_expires_on date default null,
  p_lot_id     uuid default null
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delta   numeric(12,3);
  v_current numeric(12,3);
  v_after   numeric(12,3);
  v_name    text;
begin
  perform public.require_permission(p_org, 'inventory:adjust');

  if p_type not in ('entry', 'return', 'loss', 'breakage', 'expired', 'supplier_return', 'adjustment', 'count') then
    raise exception 'invalid_movement_type' using errcode = 'P0001';
  end if;
  if p_quantity is null or (p_type <> 'count' and p_quantity = 0) or (p_type not in ('adjustment', 'count') and p_quantity < 0) or (p_type = 'count' and p_quantity < 0) then
    raise exception 'invalid_quantity' using errcode = 'P0001';
  end if;
  if p_type in ('adjustment', 'count', 'loss', 'breakage', 'expired', 'supplier_return') and char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if p_unit_cost is not null and p_unit_cost < 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;

  select stock, name into v_current, v_name from public.products where id = p_product and org_id = p_org;
  if not found then
    raise exception 'product_not_found' using errcode = 'P0001';
  end if;

  v_delta := case
    when p_type in ('entry', 'return') then p_quantity
    when p_type in ('loss', 'breakage', 'expired', 'supplier_return') then -p_quantity
    when p_type = 'adjustment' then p_quantity
    when p_type = 'count' then p_quantity - v_current
  end;
  if v_delta = 0 then
    return v_current; -- conteo sin diferencias: nada que registrar
  end if;

  v_after := public.apply_stock_movement(p_org, p_product, p_type, v_delta, p_reason, 'manual', null, p_unit_cost, p_lot_code, p_expires_on, p_lot_id);
  perform public.log_event(p_org, 'stock.' || p_type, 'products', p_product::text,
    format('%s: %s%s (saldo %s)', v_name, case when v_delta > 0 then '+' else '' end, v_delta, v_after),
    jsonb_build_object('type', p_type, 'quantity', v_delta, 'stock_after', v_after, 'reason', p_reason));
  return v_after;
end;
$$;

-- ===== 20261217000004_finance_cash.sql =====
-- =============================================================================
-- KIOSKO NEXUS — 0004 Finanzas y caja
-- =============================================================================
-- Dos libros con significado distinto (nunca se mezclan):
--   * finance_movements: ingresos y egresos de DINERO del negocio (criterio de
--     caja). Una venta de contado genera un ingreso por medio de pago; una venta
--     fiada NO es ingreso hasta que se cobra.
--   * cash_movements: el dinero FÍSICO del cajón durante una sesión de caja
--     (apertura, ventas en efectivo, vueltos, retiros, gastos pagados con caja).
--     De acá sale el efectivo esperado en el arqueo.
-- La facturación (ventas) y la ganancia bruta (precio − costo) salen de las
-- tablas de ventas; ninguna cifra considera "ganancia" al total vendido.
-- =============================================================================

create table public.finance_categories (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  kind        text not null check (kind in ('income', 'expense')),
  name        text not null check (char_length(btrim(name)) between 2 and 60),
  system_key  text check (system_key in ('sales', 'credit_collection', 'other_income', 'extraordinary_income',
                                        'purchases', 'services', 'rent', 'operating', 'transport', 'salaries', 'taxes', 'other_expense')),
  created_at  timestamptz not null default now()
);
create unique index finance_categories_org_name_unique on public.finance_categories (org_id, kind, lower(btrim(name)));
create unique index finance_categories_org_system_unique on public.finance_categories (org_id, system_key) where system_key is not null;

create table public.cash_registers (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 40),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index cash_registers_org_name_unique on public.cash_registers (org_id, lower(btrim(name)));

create table public.cash_sessions (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  register_id     uuid not null references public.cash_registers (id),
  number          bigint not null,
  status          text not null default 'open' check (status in ('open', 'closed')),
  opened_by       uuid references auth.users (id) on delete set null,
  opened_at       timestamptz not null default now(),
  opening_amount  numeric(14,2) not null check (opening_amount >= 0),
  opening_notes   text check (char_length(opening_notes) <= 500),
  closed_by       uuid references auth.users (id) on delete set null,
  closed_at       timestamptz,
  expected_cash   numeric(14,2),
  counted_cash    numeric(14,2) check (counted_cash >= 0),
  difference      numeric(14,2),
  closing_notes   text check (char_length(closing_notes) <= 1000),
  summary         jsonb,           -- totales por medio de pago al cierre
  unique (org_id, number),
  check ((status = 'open') = (closed_at is null))
);
-- Una sola sesión abierta por caja.
create unique index cash_sessions_one_open on public.cash_sessions (register_id) where status = 'open';
create index cash_sessions_org_idx on public.cash_sessions (org_id, opened_at desc);

create table public.cash_movements (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references public.organizations (id) on delete cascade,
  session_id      uuid not null references public.cash_sessions (id) on delete cascade,
  type            text not null check (type in ('opening', 'sale', 'sale_cancel', 'income', 'expense', 'withdrawal', 'deposit', 'credit_payment', 'supplier_payment')),
  amount          numeric(14,2) not null,          -- con signo: + entra al cajón, − sale
  description     text check (char_length(description) <= 300),
  reference_type  text check (reference_type in ('sale', 'finance', 'customer_payment', 'supplier_payment')),
  reference_id    uuid,
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  check (type = 'opening' or amount <> 0)
);
create index cash_movements_session_idx on public.cash_movements (session_id, created_at);
create trigger cash_movements_immutable before update or delete on public.cash_movements
  for each row when (pg_trigger_depth() = 0) execute function public.immutable_row();

create table public.finance_movements (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations (id) on delete cascade,
  kind               text not null check (kind in ('income', 'expense')),
  category_id        uuid not null references public.finance_categories (id),
  amount             numeric(14,2) not null check (amount <> 0),   -- negativo solo en reversiones
  payment_method_id  uuid references public.payment_methods (id),
  occurred_on        date not null,
  description        text check (char_length(description) <= 300),
  source             text not null default 'manual' check (source in ('manual', 'sale', 'sale_cancel', 'credit_payment', 'purchase', 'supplier_payment', 'cash', 'reversal')),
  source_id          uuid,
  cash_session_id    uuid references public.cash_sessions (id),
  reverses_id        uuid references public.finance_movements (id),
  voided_at          timestamptz,
  voided_by          uuid references auth.users (id) on delete set null,
  void_reason        text check (char_length(void_reason) <= 300),
  created_by         uuid references auth.users (id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  check (amount > 0 or reverses_id is not null or source = 'sale_cancel')
);
create index finance_movements_org_date_idx on public.finance_movements (org_id, occurred_on desc);
create index finance_movements_source_idx on public.finance_movements (source, source_id);

-- Inmutable salvo para marcar la anulación (una sola vez).
create or replace function public.finance_movements_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    raise exception 'immutable_record' using errcode = 'P0001';
  end if;
  if old.voided_at is not null
     or (to_jsonb(new) - array['voided_at', 'voided_by', 'void_reason']) <> (to_jsonb(old) - array['voided_at', 'voided_by', 'void_reason']) then
    raise exception 'immutable_record' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger finance_movements_guard before update or delete on public.finance_movements
  for each row execute function public.finance_movements_guard();

-- ---------------------------------------------------------------------------
-- Helpers internos
-- ---------------------------------------------------------------------------
create or replace function public.finance_category_id(p_org uuid, p_key text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.finance_categories where org_id = p_org and system_key = p_key;
$$;

create or replace function public.cash_method_id(p_org uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.payment_methods where org_id = p_org and kind = 'cash' order by active desc, sort_order limit 1;
$$;

-- Sesión abierta del comercio (si hay varias cajas, la indicada; si no, la única abierta).
create or replace function public.open_session_for(p_org uuid, p_session uuid default null)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_n  integer;
begin
  if p_session is not null then
    select id into v_id from public.cash_sessions where id = p_session and org_id = p_org and status = 'open';
    if v_id is null then
      raise exception 'cash_closed' using errcode = 'P0001';
    end if;
    return v_id;
  end if;
  select count(*), min(id::text)::uuid into v_n, v_id from public.cash_sessions where org_id = p_org and status = 'open';
  if v_n = 0 then
    raise exception 'cash_closed' using errcode = 'P0001';
  elsif v_n > 1 then
    raise exception 'cash_session_required' using errcode = 'P0001';
  end if;
  return v_id;
end;
$$;

create or replace function public.cash_expected(p_session uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  -- Solo miembros del comercio dueño de la sesión (la función se expone vía RPC).
  select coalesce(sum(m.amount), 0)::numeric(14,2)
  from public.cash_movements m
  where m.session_id = p_session and public.is_org_member(m.org_id);
$$;

-- ---------------------------------------------------------------------------
-- RPC: apertura de caja
-- ---------------------------------------------------------------------------
create or replace function public.open_cash_session(p_org uuid, p_register uuid, p_opening_amount numeric, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     uuid;
  v_number bigint;
begin
  perform public.require_permission(p_org, 'cash:operate');
  if p_opening_amount is null or p_opening_amount < 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  perform 1 from public.cash_registers where id = p_register and org_id = p_org and active for update;
  if not found then
    raise exception 'register_not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.cash_sessions where register_id = p_register and status = 'open') then
    raise exception 'cash_already_open' using errcode = 'P0001';
  end if;

  v_number := public.next_counter(p_org, 'cash_session');
  insert into public.cash_sessions (org_id, register_id, number, opened_by, opening_amount, opening_notes)
  values (p_org, p_register, v_number, auth.uid(), round(p_opening_amount, 2), nullif(btrim(p_notes), ''))
  returning id into v_id;

  insert into public.cash_movements (org_id, session_id, type, amount, description)
  values (p_org, v_id, 'opening', round(p_opening_amount, 2), 'Saldo inicial');

  perform public.log_event(p_org, 'cash.open', 'cash_sessions', v_id::text, format('Apertura de caja #%s con %s', v_number, p_opening_amount));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: movimientos manuales de caja
--   income      ingreso de dinero al cajón que es ingreso del negocio (finanzas)
--   expense     gasto pagado con efectivo del cajón (egreso en finanzas)
--   withdrawal  retiro de efectivo (p. ej. a la caja fuerte o el dueño): solo cajón
--   deposit     refuerzo de cambio: solo cajón
-- ---------------------------------------------------------------------------
create or replace function public.register_cash_movement(
  p_org          uuid,
  p_session      uuid,
  p_type         text,
  p_amount       numeric,
  p_description  text,
  p_category     uuid default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session   uuid;
  v_id        bigint;
  v_fin       uuid;
  v_cat       uuid;
  v_cat_kind  text;
  v_today     date := public.org_local_date(p_org, now());
begin
  perform public.require_permission(p_org, 'cash:operate');
  if p_type not in ('income', 'expense', 'withdrawal', 'deposit') then
    raise exception 'invalid_movement_type' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_description, ''))) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;

  select id into v_session from public.cash_sessions where id = p_session and org_id = p_org and status = 'open' for update;
  if v_session is null then
    raise exception 'cash_closed' using errcode = 'P0001';
  end if;

  if p_type in ('withdrawal', 'expense') and public.cash_expected(v_session) < p_amount then
    raise exception 'insufficient_cash' using errcode = 'P0001';
  end if;

  if p_type in ('income', 'expense') then
    if p_category is not null then
      select id, kind into v_cat, v_cat_kind from public.finance_categories where id = p_category and org_id = p_org;
      if v_cat is null or v_cat_kind <> p_type then
        raise exception 'invalid_category' using errcode = 'P0001';
      end if;
    else
      v_cat := public.finance_category_id(p_org, case when p_type = 'income' then 'other_income' else 'other_expense' end);
    end if;
    insert into public.finance_movements (org_id, kind, category_id, amount, payment_method_id, occurred_on, description, source, cash_session_id)
    values (p_org, p_type, v_cat, round(p_amount, 2), public.cash_method_id(p_org), v_today, btrim(p_description), 'cash', v_session)
    returning id into v_fin;
  end if;

  insert into public.cash_movements (org_id, session_id, type, amount, description, reference_type, reference_id)
  values (p_org, v_session, p_type,
          case when p_type in ('income', 'deposit') then round(p_amount, 2) else -round(p_amount, 2) end,
          btrim(p_description), case when v_fin is not null then 'finance' end, v_fin)
  returning id into v_id;

  perform public.log_event(p_org, 'cash.' || p_type, 'cash_sessions', v_session::text, format('%s: %s', btrim(p_description), p_amount));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: ingresos y egresos manuales (finanzas)
-- Si se pagan/cobran en efectivo desde la caja abierta (p_from_cash), también
-- mueven el cajón para que el arqueo cierre.
-- ---------------------------------------------------------------------------
create or replace function public.record_finance_movement(
  p_org          uuid,
  p_kind         text,
  p_category     uuid,
  p_amount       numeric,
  p_method       uuid,
  p_occurred_on  date,
  p_description  text,
  p_from_cash    boolean default false,
  p_session      uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id        uuid;
  v_cat_kind  text;
  v_method    public.payment_methods;
  v_session   uuid;
begin
  perform public.require_permission(p_org, 'finance:manage');
  if p_kind not in ('income', 'expense') then
    raise exception 'invalid_movement_type' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  select kind into v_cat_kind from public.finance_categories where id = p_category and org_id = p_org;
  if v_cat_kind is null or v_cat_kind <> p_kind then
    raise exception 'invalid_category' using errcode = 'P0001';
  end if;
  if p_method is not null then
    select * into v_method from public.payment_methods where id = p_method and org_id = p_org;
    if not found or v_method.kind = 'account' then
      raise exception 'invalid_payment_method' using errcode = 'P0001';
    end if;
  end if;
  if p_occurred_on is null or p_occurred_on > public.org_local_date(p_org, now()) + 1 then
    raise exception 'invalid_date' using errcode = 'P0001';
  end if;

  if p_from_cash then
    if v_method.kind is distinct from 'cash' then
      raise exception 'invalid_payment_method' using errcode = 'P0001';
    end if;
    v_session := public.open_session_for(p_org, p_session);
    perform 1 from public.cash_sessions where id = v_session for update;
    if p_kind = 'expense' and public.cash_expected(v_session) < p_amount then
      raise exception 'insufficient_cash' using errcode = 'P0001';
    end if;
  end if;

  insert into public.finance_movements (org_id, kind, category_id, amount, payment_method_id, occurred_on, description, source, cash_session_id)
  values (p_org, p_kind, p_category, round(p_amount, 2), p_method, p_occurred_on, nullif(btrim(p_description), ''), 'manual', v_session)
  returning id into v_id;

  if v_session is not null then
    insert into public.cash_movements (org_id, session_id, type, amount, description, reference_type, reference_id)
    values (p_org, v_session, p_kind, case when p_kind = 'income' then round(p_amount, 2) else -round(p_amount, 2) end,
            coalesce(nullif(btrim(p_description), ''), 'Movimiento de finanzas'), 'finance', v_id);
  end if;

  perform public.log_event(p_org, 'finance.' || p_kind, 'finance_movements', v_id::text, format('%s %s', p_description, p_amount));
  return v_id;
end;
$$;

-- Anulación de un movimiento manual: queda la reversión (no se borra nada).
-- Si el movimiento había pasado por una caja que sigue abierta, también se revierte en el cajón.
create or replace function public.void_finance_movement(p_org uuid, p_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mov  public.finance_movements;
  v_rev  uuid;
  v_open boolean;
begin
  perform public.require_permission(p_org, 'finance:manage');
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  select * into v_mov from public.finance_movements where id = p_id and org_id = p_org for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_mov.voided_at is not null or v_mov.reverses_id is not null then
    raise exception 'already_voided' using errcode = 'P0001';
  end if;
  if v_mov.source not in ('manual', 'cash') then
    raise exception 'void_from_source' using errcode = 'P0001'; -- se anula desde la venta / compra / cobro
  end if;
  if v_mov.cash_session_id is not null then
    select status = 'open' into v_open from public.cash_sessions where id = v_mov.cash_session_id for update;
    if not v_open then
      raise exception 'cash_session_closed' using errcode = 'P0001';
    end if;
  end if;

  update public.finance_movements set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason) where id = p_id;
  insert into public.finance_movements (org_id, kind, category_id, amount, payment_method_id, occurred_on, description, source, source_id, cash_session_id, reverses_id)
  values (p_org, v_mov.kind, v_mov.category_id, -v_mov.amount, v_mov.payment_method_id, public.org_local_date(p_org, now()),
          'Anulación: ' || btrim(p_reason), 'reversal', v_mov.id, v_mov.cash_session_id, v_mov.id)
  returning id into v_rev;

  if v_mov.cash_session_id is not null then
    insert into public.cash_movements (org_id, session_id, type, amount, description, reference_type, reference_id)
    values (p_org, v_mov.cash_session_id, v_mov.kind,
            case when v_mov.kind = 'income' then -v_mov.amount else v_mov.amount end,
            'Anulación: ' || btrim(p_reason), 'finance', v_rev);
  end if;

  perform public.log_event(p_org, 'finance.void', 'finance_movements', p_id::text, btrim(p_reason));
  return v_rev;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: cierre de caja con arqueo
-- ---------------------------------------------------------------------------
create or replace function public.close_cash_session(p_org uuid, p_session uuid, p_counted numeric, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s        public.cash_sessions;
  v_expected numeric(14,2);
  v_diff     numeric(14,2);
  v_summary  jsonb;
  v_tol      numeric(14,2);
begin
  perform public.require_permission(p_org, 'cash:operate');
  if p_counted is null or p_counted < 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  select * into v_s from public.cash_sessions where id = p_session and org_id = p_org for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_s.status <> 'open' then
    raise exception 'cash_closed' using errcode = 'P0001';
  end if;

  v_expected := public.cash_expected(p_session);
  v_diff := round(p_counted, 2) - v_expected;
  select cash_diff_tolerance into v_tol from public.organizations where id = p_org;
  if v_diff <> 0 and abs(v_diff) > v_tol and char_length(btrim(coalesce(p_notes, ''))) < 3 then
    raise exception 'difference_requires_note' using errcode = 'P0001';
  end if;

  -- Resumen del turno: movimientos del cajón por tipo y ventas por medio de pago.
  select jsonb_build_object(
    'cash', coalesce((select jsonb_object_agg(type, total) from (
                select type, sum(amount)::numeric(14,2) total from public.cash_movements where session_id = p_session group by type) t), '{}'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('method', name, 'kind', kind, 'total', total, 'count', n) order by total desc) from (
                select pm.name, pm.kind, sum(sp.amount)::numeric(14,2) total, count(distinct s.id) n
                from public.sales s
                join public.sale_payments sp on sp.sale_id = s.id
                join public.payment_methods pm on pm.id = sp.payment_method_id
                where s.cash_session_id = p_session and s.status = 'completed'
                group by pm.name, pm.kind) t), '[]'::jsonb),
    'sales_count', (select count(*) from public.sales where cash_session_id = p_session and status = 'completed'),
    'sales_total', (select coalesce(sum(total), 0) from public.sales where cash_session_id = p_session and status = 'completed'),
    'cancelled_count', (select count(*) from public.sales where cash_session_id = p_session and status = 'cancelled')
  ) into v_summary;

  update public.cash_sessions set
    status = 'closed', closed_by = auth.uid(), closed_at = now(),
    expected_cash = v_expected, counted_cash = round(p_counted, 2), difference = v_diff,
    closing_notes = nullif(btrim(p_notes), ''), summary = v_summary
  where id = p_session;

  perform public.log_event(p_org, 'cash.close', 'cash_sessions', p_session::text,
    format('Cierre de caja #%s: esperado %s, contado %s, diferencia %s', v_s.number, v_expected, p_counted, v_diff));

  return jsonb_build_object('expected', v_expected, 'counted', round(p_counted, 2), 'difference', v_diff, 'summary', v_summary);
end;
$$;

-- ===== 20261217000005_customers_sales.sql =====
-- =============================================================================
-- KIOSKO NEXUS — 0005 Clientes, fiados (cuenta corriente) y ventas
-- =============================================================================

create table public.customers (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 2 and 100),
  phone         text check (char_length(phone) <= 40),
  email         text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  document      text check (char_length(document) <= 20),
  address       text check (char_length(address) <= 200),
  notes         text check (char_length(notes) <= 1000),
  credit_limit  numeric(14,2) check (credit_limit is null or credit_limit >= 0),
  due_days      integer check (due_days is null or due_days between 1 and 365),  -- vencimiento propio (si no, el del comercio)
  balance       numeric(14,2) not null default 0,   -- deuda actual; solo cambia por customer_movements
  active        boolean not null default true,
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index customers_org_name_idx on public.customers (org_id, lower(name));
create trigger customers_updated_at before update on public.customers for each row execute function public.set_updated_at();
create trigger customers_org_immutable before update on public.customers for each row execute function public.prevent_org_change();
create trigger customers_audit after insert or delete or update of name, phone, email, document, address, notes, credit_limit, due_days, active
  on public.customers for each row execute function public.audit_row();

create or replace function public.customers_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.balance := 0;
  return new;
end;
$$;
create trigger customers_before_insert before insert on public.customers for each row execute function public.customers_before_insert();

-- Libro de la cuenta corriente: + aumenta la deuda (venta fiada), − la reduce (pago).
create table public.customer_movements (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations (id) on delete cascade,
  customer_id        uuid not null references public.customers (id),
  type               text not null check (type in ('sale', 'sale_cancel', 'payment', 'payment_void', 'adjustment')),
  amount             numeric(14,2) not null check (amount <> 0),
  balance_after      numeric(14,2) not null,
  due_on             date,
  sale_id            uuid,
  payment_method_id  uuid references public.payment_methods (id),
  client_uuid        uuid,
  notes              text check (char_length(notes) <= 300),
  created_by         uuid references auth.users (id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now()
);
create index customer_movements_customer_idx on public.customer_movements (customer_id, created_at desc);
create unique index customer_movements_client_uuid on public.customer_movements (org_id, client_uuid) where client_uuid is not null;
create trigger customer_movements_immutable before update or delete on public.customer_movements
  for each row when (pg_trigger_depth() = 0) execute function public.immutable_row();

create or replace function public.apply_customer_movement(
  p_org uuid, p_customer uuid, p_type text, p_amount numeric,
  p_sale uuid default null, p_method uuid default null, p_notes text default null, p_client_uuid uuid default null, p_due_on date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c     public.customers;
  v_after numeric(14,2);
  v_id    uuid;
begin
  select * into v_c from public.customers where id = p_customer and org_id = p_org for update;
  if not found then
    raise exception 'customer_not_found' using errcode = 'P0001';
  end if;
  v_after := v_c.balance + p_amount;
  if p_type = 'sale' and v_c.credit_limit is not null and v_after > v_c.credit_limit then
    raise exception 'credit_limit_exceeded' using errcode = 'P0001',
      detail = format('Límite %s, deuda resultante %s', v_c.credit_limit, v_after);
  end if;
  update public.customers set balance = v_after where id = p_customer;
  insert into public.customer_movements (org_id, customer_id, type, amount, balance_after, due_on, sale_id, payment_method_id, notes, client_uuid)
  values (p_org, p_customer, p_type, p_amount, v_after, p_due_on, p_sale, p_method, nullif(btrim(p_notes), ''), p_client_uuid)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Ventas
-- ---------------------------------------------------------------------------
create table public.sales (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations (id) on delete cascade,
  number            bigint not null,
  client_uuid       uuid not null,                 -- idempotencia: reintentos no duplican la venta
  status            text not null default 'completed' check (status in ('completed', 'cancelled')),
  cash_session_id   uuid not null references public.cash_sessions (id),
  customer_id       uuid references public.customers (id),
  subtotal          numeric(14,2) not null check (subtotal >= 0),
  discount_total    numeric(14,2) not null default 0 check (discount_total >= 0),
  total             numeric(14,2) not null check (total >= 0),
  cost_total        numeric(14,2) not null check (cost_total >= 0),
  gross_profit      numeric(14,2) generated always as (total - cost_total) stored,
  paid_total        numeric(14,2) not null,        -- lo entregado por el cliente (incluye el vuelto)
  change_amount     numeric(14,2) not null default 0 check (change_amount >= 0),
  items_count       numeric(12,3) not null,
  notes             text check (char_length(notes) <= 500),
  local_date        date not null,                 -- día del comercio (zona horaria)
  created_by        uuid references auth.users (id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  cancelled_by      uuid references auth.users (id) on delete set null,
  cancelled_at      timestamptz,
  cancel_reason     text check (char_length(cancel_reason) <= 300),
  unique (org_id, number),
  unique (org_id, client_uuid),
  check (total = subtotal - discount_total),
  check ((status = 'cancelled') = (cancelled_at is not null))
);
create index sales_org_created_idx on public.sales (org_id, created_at desc);
create index sales_org_date_idx on public.sales (org_id, local_date) where status = 'completed';
create index sales_session_idx on public.sales (cash_session_id);
create index sales_customer_idx on public.sales (customer_id) where customer_id is not null;

create table public.sale_items (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  sale_id         uuid not null references public.sales (id) on delete cascade,
  product_id      uuid references public.products (id),           -- null = "varios" (sin producto)
  description     text not null check (char_length(description) between 1 and 120),
  quantity        numeric(12,3) not null check (quantity > 0),
  unit_price      numeric(14,2) not null check (unit_price >= 0),
  unit_cost       numeric(14,2) not null default 0 check (unit_cost >= 0),  -- costo al momento de la venta
  discount        numeric(14,2) not null default 0 check (discount >= 0),
  line_total      numeric(14,2) not null check (line_total >= 0),
  position        smallint not null,
  check (line_total = round(quantity * unit_price, 2) - discount)
);
create index sale_items_sale_idx on public.sale_items (sale_id);
create index sale_items_product_idx on public.sale_items (org_id, product_id);

create table public.sale_payments (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations (id) on delete cascade,
  sale_id            uuid not null references public.sales (id) on delete cascade,
  payment_method_id  uuid not null references public.payment_methods (id),
  amount             numeric(14,2) not null check (amount > 0),   -- importe aplicado a la venta (sin vuelto)
  tendered           numeric(14,2) not null check (tendered >= amount)  -- lo entregado con este medio
);
create index sale_payments_sale_idx on public.sale_payments (sale_id);

-- Ventas, ítems y pagos solo se escriben desde create_sale / cancel_sale.
create or replace function public.sales_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    raise exception 'immutable_record' using errcode = 'P0001';
  end if;
  -- Única transición permitida: completed → cancelled (con motivo).
  if old.status <> 'completed' or new.status <> 'cancelled'
     -- (gross_profit es generada: en un trigger BEFORE todavía no está calculada en NEW)
     or (to_jsonb(new) - array['status', 'cancelled_by', 'cancelled_at', 'cancel_reason', 'gross_profit'])
        <> (to_jsonb(old) - array['status', 'cancelled_by', 'cancelled_at', 'cancel_reason', 'gross_profit']) then
    raise exception 'immutable_record' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger sales_guard before update or delete on public.sales for each row execute function public.sales_guard();
create trigger sale_items_immutable before update or delete on public.sale_items
  for each row when (pg_trigger_depth() = 0) execute function public.immutable_row();
create trigger sale_payments_immutable before update or delete on public.sale_payments
  for each row when (pg_trigger_depth() = 0) execute function public.immutable_row();

-- ---------------------------------------------------------------------------
-- RPC: confirmar una venta (todo o nada, en una sola transacción)
--   p_items    [{ "product_id": uuid | null, "quantity": n, "discount": n,
--                 "description": text (solo "varios"), "unit_price": n (solo "varios") }]
--   p_payments [{ "method_id": uuid, "amount": n }]   (amount = entregado)
-- Los precios y costos de los productos se toman de la base, nunca del cliente.
-- ---------------------------------------------------------------------------
create or replace function public.create_sale(
  p_org          uuid,
  p_client_uuid  uuid,
  p_items        jsonb,
  p_payments     jsonb,
  p_discount     numeric default 0,
  p_customer     uuid default null,
  p_notes        text default null,
  p_session      uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing   public.sales;
  v_session    uuid;
  v_sale       uuid := gen_random_uuid();
  v_number     bigint;
  v_today      date := public.org_local_date(p_org, now());
  v_item       jsonb;
  v_product    public.products;
  v_qty        numeric(12,3);
  v_price      numeric(14,2);
  v_cost       numeric(14,2);
  v_line_disc  numeric(14,2);
  v_line       numeric(14,2);
  v_desc       text;
  v_lines      jsonb := '[]'::jsonb;
  v_pos        integer := 0;
  v_subtotal   numeric(14,2) := 0;
  v_cost_total numeric(14,2) := 0;
  v_count      numeric(12,3) := 0;
  v_any_disc   boolean := false;
  v_discount   numeric(14,2) := round(coalesce(p_discount, 0), 2);
  v_total      numeric(14,2);
  v_pay        jsonb;
  v_method     public.payment_methods;
  v_amount     numeric(14,2);
  v_tendered   numeric(14,2) := 0;
  v_cash_in    numeric(14,2) := 0;
  v_non_cash   numeric(14,2) := 0;
  v_account    numeric(14,2) := 0;
  v_change     numeric(14,2);
  v_remaining  numeric(14,2);
  v_apply      numeric(14,2);
  v_due_days   integer;
  v_cat_sales  uuid := public.finance_category_id(p_org, 'sales');
  v_methods    jsonb := '[]'::jsonb;
begin
  perform public.require_permission(p_org, 'pos:sell');

  if p_client_uuid is null then
    raise exception 'client_uuid_required' using errcode = 'P0001';
  end if;
  -- Idempotencia: el mismo pedido reenviado devuelve la venta ya registrada.
  select * into v_existing from public.sales where org_id = p_org and client_uuid = p_client_uuid;
  if found then
    return jsonb_build_object('id', v_existing.id, 'number', v_existing.number, 'total', v_existing.total,
                              'change', v_existing.change_amount, 'duplicate', true);
  end if;

  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'empty_sale' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_items) > 300 then
    raise exception 'too_many_items' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_payments) is distinct from 'array' or jsonb_array_length(p_payments) = 0 then
    raise exception 'payment_required' using errcode = 'P0001';
  end if;
  if v_discount < 0 then
    raise exception 'invalid_discount' using errcode = 'P0001';
  end if;

  v_session := public.open_session_for(p_org, p_session);
  perform 1 from public.cash_sessions where id = v_session for share;

  if p_customer is not null and not exists (select 1 from public.customers where id = p_customer and org_id = p_org and active) then
    raise exception 'customer_not_found' using errcode = 'P0001';
  end if;

  -- 1) Calcular las líneas con precios y costos de la base
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_pos := v_pos + 1;
    v_qty := round((v_item ->> 'quantity')::numeric, 3);
    v_line_disc := round(coalesce((v_item ->> 'discount')::numeric, 0), 2);
    if v_qty is null or v_qty <= 0 or v_qty > 100000 then
      raise exception 'invalid_quantity' using errcode = 'P0001';
    end if;
    if v_line_disc < 0 then
      raise exception 'invalid_discount' using errcode = 'P0001';
    end if;
    v_any_disc := v_any_disc or v_line_disc > 0;

    if nullif(v_item ->> 'product_id', '') is not null then
      select * into v_product from public.products where id = (v_item ->> 'product_id')::uuid and org_id = p_org;
      if not found or not v_product.active then
        raise exception 'product_not_found' using errcode = 'P0001';
      end if;
      if v_product.unit = 'unit' and v_qty <> trunc(v_qty) then
        raise exception 'invalid_quantity' using errcode = 'P0001';
      end if;
      v_price := v_product.sale_price;
      v_cost := v_product.cost_price;
      v_desc := v_product.name;
    else
      v_product := null;
      v_desc := left(btrim(coalesce(v_item ->> 'description', '')), 120);
      v_price := round((v_item ->> 'unit_price')::numeric, 2);
      v_cost := 0;
      if v_desc = '' then v_desc := 'Varios'; end if;
      if v_price is null or v_price <= 0 then
        raise exception 'invalid_price' using errcode = 'P0001';
      end if;
    end if;

    v_line := round(v_qty * v_price, 2) - v_line_disc;
    if v_line < 0 then
      raise exception 'invalid_discount' using errcode = 'P0001';
    end if;

    v_lines := v_lines || jsonb_build_object('product_id', v_product.id, 'description', v_desc, 'quantity', v_qty,
                                             'unit_price', v_price, 'unit_cost', v_cost, 'discount', v_line_disc,
                                             'line_total', v_line, 'position', v_pos);
    v_subtotal := v_subtotal + v_line;
    v_cost_total := v_cost_total + round(v_qty * v_cost, 2);
    v_count := v_count + v_qty;
  end loop;

  if (v_discount > 0 or v_any_disc) and not public.has_permission(p_org, 'pos:discount') then
    raise exception 'forbidden: pos:discount' using errcode = '42501';
  end if;
  if v_discount > v_subtotal then
    raise exception 'invalid_discount' using errcode = 'P0001';
  end if;
  v_total := v_subtotal - v_discount;

  -- 2) Validar los pagos. Solo el efectivo admite vuelto.
  for v_pay in select value from jsonb_array_elements(p_payments)
  loop
    select * into v_method from public.payment_methods where id = (v_pay ->> 'method_id')::uuid and org_id = p_org and active;
    if not found then
      raise exception 'invalid_payment_method' using errcode = 'P0001';
    end if;
    v_amount := round((v_pay ->> 'amount')::numeric, 2);
    if v_amount is null or v_amount <= 0 then
      raise exception 'invalid_amount' using errcode = 'P0001';
    end if;
    v_tendered := v_tendered + v_amount;
    if v_method.kind = 'cash' then
      v_cash_in := v_cash_in + v_amount;
    elsif v_method.kind = 'account' then
      v_account := v_account + v_amount;
    else
      v_non_cash := v_non_cash + v_amount;
    end if;
    v_methods := v_methods || jsonb_build_object('id', v_method.id, 'kind', v_method.kind, 'amount', v_amount);
  end loop;

  if v_tendered < v_total then
    raise exception 'insufficient_payment' using errcode = 'P0001',
      detail = format('Total %s, pagado %s', v_total, v_tendered);
  end if;
  if v_non_cash + v_account > v_total then
    raise exception 'overpayment_non_cash' using errcode = 'P0001';
  end if;
  v_change := v_tendered - v_total;   -- siempre ≤ efectivo entregado

  if v_account > 0 then
    if p_customer is null then
      raise exception 'customer_required' using errcode = 'P0001';
    end if;
    perform public.require_permission(p_org, 'credit:sell');
  end if;

  -- 3) Registrar la venta, sus ítems y el stock
  v_number := public.next_counter(p_org, 'sale');
  insert into public.sales (id, org_id, number, client_uuid, cash_session_id, customer_id, subtotal, discount_total, total,
                            cost_total, paid_total, change_amount, items_count, notes, local_date)
  values (v_sale, p_org, v_number, p_client_uuid, v_session, p_customer, v_subtotal, v_discount, v_total,
          v_cost_total, v_tendered, v_change, v_count, nullif(btrim(p_notes), ''), v_today);

  -- Orden por producto: los bloqueos de stock siempre en el mismo orden (sin interbloqueos)
  for v_item in select value from jsonb_array_elements(v_lines) order by value ->> 'product_id' nulls last, (value ->> 'position')::int
  loop
    insert into public.sale_items (org_id, sale_id, product_id, description, quantity, unit_price, unit_cost, discount, line_total, position)
    values (p_org, v_sale, nullif(v_item ->> 'product_id', '')::uuid, v_item ->> 'description', (v_item ->> 'quantity')::numeric,
            (v_item ->> 'unit_price')::numeric, (v_item ->> 'unit_cost')::numeric, (v_item ->> 'discount')::numeric,
            (v_item ->> 'line_total')::numeric, (v_item ->> 'position')::smallint);
    if nullif(v_item ->> 'product_id', '') is not null then
      perform public.apply_stock_movement(p_org, (v_item ->> 'product_id')::uuid, 'sale', -(v_item ->> 'quantity')::numeric,
                                          null, 'sale', v_sale, (v_item ->> 'unit_cost')::numeric);
    end if;
  end loop;

  -- 4) Pagos con el importe aplicado: primero los que no dan vuelto, el efectivo al final
  v_remaining := v_total;
  for v_pay in select value from jsonb_array_elements(v_methods) order by (value ->> 'kind' = 'cash')
  loop
    v_amount := (v_pay ->> 'amount')::numeric;
    v_apply := least(v_amount, v_remaining);
    v_remaining := v_remaining - v_apply;
    if v_apply > 0 then
      insert into public.sale_payments (org_id, sale_id, payment_method_id, amount, tendered)
      values (p_org, v_sale, (v_pay ->> 'id')::uuid, v_apply, v_amount);

      if v_pay ->> 'kind' = 'account' then
        select coalesce(c.due_days, o.credit_due_days) into v_due_days
          from public.customers c join public.organizations o on o.id = c.org_id where c.id = p_customer;
        perform public.apply_customer_movement(p_org, p_customer, 'sale', v_apply, v_sale, (v_pay ->> 'id')::uuid,
                                               format('Venta #%s', v_number), null, v_today + v_due_days);
      else
        insert into public.finance_movements (org_id, kind, category_id, amount, payment_method_id, occurred_on, description, source, source_id, cash_session_id)
        values (p_org, 'income', v_cat_sales, v_apply, (v_pay ->> 'id')::uuid, v_today, format('Venta #%s', v_number), 'sale', v_sale,
                case when v_pay ->> 'kind' = 'cash' then v_session end);
      end if;
    end if;
  end loop;

  -- 5) Efectivo neto al cajón (entregado − vuelto)
  if v_cash_in - v_change > 0 then
    insert into public.cash_movements (org_id, session_id, type, amount, description, reference_type, reference_id)
    values (p_org, v_session, 'sale', v_cash_in - v_change, format('Venta #%s', v_number), 'sale', v_sale);
  end if;

  perform public.log_event(p_org, 'sale.create', 'sales', v_sale::text, format('Venta #%s por %s', v_number, v_total));

  return jsonb_build_object('id', v_sale, 'number', v_number, 'total', v_total, 'change', v_change, 'duplicate', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: anular una venta (con permiso, motivo y auditoría)
-- Reingresa el stock, devuelve el efectivo desde la caja abierta, revierte los
-- ingresos en finanzas y la deuda fiada. La venta queda registrada como anulada.
-- ---------------------------------------------------------------------------
create or replace function public.cancel_sale(p_org uuid, p_sale uuid, p_reason text, p_session uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale      public.sales;
  v_item      public.sale_items;
  v_pay       record;
  v_cash      numeric(14,2) := 0;
  v_session   uuid;
  v_today     date := public.org_local_date(p_org, now());
begin
  perform public.require_permission(p_org, 'sales:cancel');
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;

  select * into v_sale from public.sales where id = p_sale and org_id = p_org for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_sale.status <> 'completed' then
    raise exception 'already_cancelled' using errcode = 'P0001';
  end if;

  -- Efectivo neto que había entrado al cajón por esta venta
  select coalesce(sum(amount), 0) into v_cash from public.cash_movements
    where reference_type = 'sale' and reference_id = p_sale;
  if v_cash > 0 then
    -- Se devuelve desde la caja de la venta si sigue abierta; si no, desde la caja abierta actual.
    if exists (select 1 from public.cash_sessions where id = v_sale.cash_session_id and status = 'open') then
      v_session := v_sale.cash_session_id;
    else
      v_session := public.open_session_for(p_org, p_session);
    end if;
    perform 1 from public.cash_sessions where id = v_session for update;
    if public.cash_expected(v_session) < v_cash then
      raise exception 'insufficient_cash' using errcode = 'P0001';
    end if;
    insert into public.cash_movements (org_id, session_id, type, amount, description, reference_type, reference_id)
    values (p_org, v_session, 'sale_cancel', -v_cash, format('Anulación venta #%s', v_sale.number), 'sale', p_sale);
  end if;

  for v_item in select * from public.sale_items where sale_id = p_sale and product_id is not null order by product_id loop
    perform public.apply_stock_movement(p_org, v_item.product_id, 'sale_cancel', v_item.quantity,
                                        btrim(p_reason), 'sale', p_sale, v_item.unit_cost);
  end loop;

  for v_pay in
    select sp.amount, sp.payment_method_id, pm.kind from public.sale_payments sp
    join public.payment_methods pm on pm.id = sp.payment_method_id where sp.sale_id = p_sale
  loop
    if v_pay.kind = 'account' then
      perform public.apply_customer_movement(p_org, v_sale.customer_id, 'sale_cancel', -v_pay.amount, p_sale, v_pay.payment_method_id,
                                             format('Anulación venta #%s', v_sale.number));
    else
      insert into public.finance_movements (org_id, kind, category_id, amount, payment_method_id, occurred_on, description, source, source_id, cash_session_id)
      values (p_org, 'income', public.finance_category_id(p_org, 'sales'), -v_pay.amount, v_pay.payment_method_id, v_today,
              format('Anulación venta #%s', v_sale.number), 'sale_cancel', p_sale, case when v_pay.kind = 'cash' then v_session end);
    end if;
  end loop;

  update public.sales set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = btrim(p_reason)
  where id = p_sale;

  perform public.log_event(p_org, 'sale.cancel', 'sales', p_sale::text, format('Venta #%s anulada: %s', v_sale.number, btrim(p_reason)));
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: cobro de fiado (pago total o parcial)
-- ---------------------------------------------------------------------------
create or replace function public.register_customer_payment(
  p_org uuid, p_customer uuid, p_amount numeric, p_method uuid, p_notes text default null,
  p_client_uuid uuid default null, p_session uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c        public.customers;
  v_method   public.payment_methods;
  v_session  uuid;
  v_after    numeric(14,2);
  v_mov      uuid;
  v_fin      uuid;
  v_today    date := public.org_local_date(p_org, now());
begin
  perform public.require_permission(p_org, 'credit:collect');
  if p_client_uuid is not null then
    select id, balance_after into v_mov, v_after from public.customer_movements where org_id = p_org and client_uuid = p_client_uuid;
    if found then
      return jsonb_build_object('id', v_mov, 'balance', v_after, 'duplicate', true);
    end if;
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  select * into v_c from public.customers where id = p_customer and org_id = p_org;
  if not found then
    raise exception 'customer_not_found' using errcode = 'P0001';
  end if;
  if round(p_amount, 2) > v_c.balance then
    raise exception 'payment_exceeds_debt' using errcode = 'P0001';
  end if;
  select * into v_method from public.payment_methods where id = p_method and org_id = p_org and active;
  if not found or v_method.kind = 'account' then
    raise exception 'invalid_payment_method' using errcode = 'P0001';
  end if;
  if v_method.kind = 'cash' then
    v_session := public.open_session_for(p_org, p_session);
    perform 1 from public.cash_sessions where id = v_session for update;
  end if;

  v_mov := public.apply_customer_movement(p_org, p_customer, 'payment', -round(p_amount, 2), null, p_method, p_notes, p_client_uuid);
  select balance into v_after from public.customers where id = p_customer;

  insert into public.finance_movements (org_id, kind, category_id, amount, payment_method_id, occurred_on, description, source, source_id, cash_session_id)
  values (p_org, 'income', public.finance_category_id(p_org, 'credit_collection'), round(p_amount, 2), p_method, v_today,
          format('Cobro de fiado: %s', v_c.name), 'credit_payment', v_mov, v_session)
  returning id into v_fin;

  if v_session is not null then
    insert into public.cash_movements (org_id, session_id, type, amount, description, reference_type, reference_id)
    values (p_org, v_session, 'credit_payment', round(p_amount, 2), format('Cobro de fiado: %s', v_c.name), 'customer_payment', v_mov);
  end if;

  perform public.log_event(p_org, 'credit.payment', 'customers', p_customer::text, format('Cobro de %s a %s (saldo %s)', p_amount, v_c.name, v_after));
  return jsonb_build_object('id', v_mov, 'balance', v_after, 'duplicate', false);
end;
$$;

-- ===== 20261217000006_purchases.sql =====
-- =============================================================================
-- KIOSKO NEXUS — 0006 Compras a proveedores y pagos
-- =============================================================================

create table public.purchases (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations (id) on delete cascade,
  number           bigint not null,
  supplier_id      uuid not null references public.suppliers (id),
  status           text not null default 'received' check (status in ('ordered', 'received', 'cancelled')),
  invoice_number   text check (char_length(invoice_number) <= 40),   -- comprobante del proveedor
  invoice_date     date,
  due_date         date,
  total            numeric(14,2) not null default 0 check (total >= 0),
  paid_amount      numeric(14,2) not null default 0 check (paid_amount >= 0),
  notes            text check (char_length(notes) <= 1000),
  client_uuid      uuid,
  received_at      timestamptz,
  received_by      uuid references auth.users (id) on delete set null,
  created_by       uuid references auth.users (id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  unique (org_id, number),
  check (paid_amount <= total)
);
create unique index purchases_client_uuid on public.purchases (org_id, client_uuid) where client_uuid is not null;
create index purchases_org_idx on public.purchases (org_id, created_at desc);
create index purchases_supplier_idx on public.purchases (supplier_id, created_at desc);

create table public.purchase_items (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  purchase_id  uuid not null references public.purchases (id) on delete cascade,
  product_id   uuid not null references public.products (id),
  quantity     numeric(12,3) not null check (quantity > 0),
  unit_cost    numeric(14,2) not null check (unit_cost >= 0),
  line_total   numeric(14,2) not null check (line_total >= 0),
  lot_code     text check (char_length(lot_code) <= 40),
  expires_on   date
);
create index purchase_items_purchase_idx on public.purchase_items (purchase_id);
create index purchase_items_product_idx on public.purchase_items (org_id, product_id);

alter table public.product_lots
  add constraint product_lots_purchase_fk foreign key (purchase_id) references public.purchases (id) on delete set null;

create table public.supplier_payments (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations (id) on delete cascade,
  supplier_id        uuid not null references public.suppliers (id),
  purchase_id        uuid references public.purchases (id),
  amount             numeric(14,2) not null check (amount > 0),
  payment_method_id  uuid not null references public.payment_methods (id),
  paid_on            date not null,
  notes              text check (char_length(notes) <= 300),
  cash_session_id    uuid references public.cash_sessions (id),
  created_by         uuid references auth.users (id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now()
);
create index supplier_payments_supplier_idx on public.supplier_payments (supplier_id, created_at desc);

create trigger purchase_items_immutable before update or delete on public.purchase_items
  for each row when (pg_trigger_depth() = 0) execute function public.immutable_row();
create trigger supplier_payments_immutable before update or delete on public.supplier_payments
  for each row when (pg_trigger_depth() = 0) execute function public.immutable_row();

-- Recepción interna: ingresa stock (con lote/vencimiento), actualiza costos.
create or replace function public.receive_purchase_items(p_org uuid, p_purchase uuid, p_update_costs boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p     public.purchases;
  v_item  public.purchase_items;
begin
  select * into v_p from public.purchases where id = p_purchase and org_id = p_org;
  for v_item in select * from public.purchase_items where purchase_id = p_purchase order by product_id loop
    perform public.apply_stock_movement(p_org, v_item.product_id, 'purchase', v_item.quantity,
                                        format('Compra #%s', v_p.number), 'purchase', p_purchase, v_item.unit_cost,
                                        v_item.lot_code, v_item.expires_on);
    if p_update_costs then
      update public.products set cost_price = v_item.unit_cost where id = v_item.product_id;
    end if;
    insert into public.product_suppliers (org_id, product_id, supplier_id, last_cost, last_purchase_at)
    values (p_org, v_item.product_id, v_p.supplier_id, v_item.unit_cost, now())
    on conflict (product_id, supplier_id) do update set last_cost = excluded.last_cost, last_purchase_at = excluded.last_purchase_at, updated_at = now();
  end loop;
end;
$$;

-- Pago interno a proveedor (egreso en finanzas y, si es efectivo de caja, el cajón).
create or replace function public.apply_supplier_payment(
  p_org uuid, p_supplier uuid, p_purchase uuid, p_amount numeric, p_method uuid, p_from_cash boolean, p_notes text, p_session uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_method  public.payment_methods;
  v_session uuid;
  v_id      uuid;
  v_today   date := public.org_local_date(p_org, now());
  v_name    text;
begin
  select * into v_method from public.payment_methods where id = p_method and org_id = p_org and active;
  if not found or v_method.kind = 'account' then
    raise exception 'invalid_payment_method' using errcode = 'P0001';
  end if;
  if p_from_cash then
    if v_method.kind <> 'cash' then
      raise exception 'invalid_payment_method' using errcode = 'P0001';
    end if;
    v_session := public.open_session_for(p_org, p_session);
    perform 1 from public.cash_sessions where id = v_session for update;
    if public.cash_expected(v_session) < p_amount then
      raise exception 'insufficient_cash' using errcode = 'P0001';
    end if;
  end if;
  select name into v_name from public.suppliers where id = p_supplier;

  insert into public.supplier_payments (org_id, supplier_id, purchase_id, amount, payment_method_id, paid_on, notes, cash_session_id)
  values (p_org, p_supplier, p_purchase, round(p_amount, 2), p_method, v_today, nullif(btrim(p_notes), ''), v_session)
  returning id into v_id;

  insert into public.finance_movements (org_id, kind, category_id, amount, payment_method_id, occurred_on, description, source, source_id, cash_session_id)
  values (p_org, 'expense', public.finance_category_id(p_org, 'purchases'), round(p_amount, 2), p_method, v_today,
          format('Pago a proveedor: %s', v_name), 'supplier_payment', v_id, v_session);

  if v_session is not null then
    insert into public.cash_movements (org_id, session_id, type, amount, description, reference_type, reference_id)
    values (p_org, v_session, 'supplier_payment', -round(p_amount, 2), format('Pago a proveedor: %s', v_name), 'supplier_payment', v_id);
  end if;

  if p_purchase is not null then
    update public.purchases set paid_amount = paid_amount + round(p_amount, 2) where id = p_purchase;
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: registrar una compra (pedido o recibida), con pago inicial opcional
--   p_items [{ "product_id": uuid, "quantity": n, "unit_cost": n, "lot_code": text, "expires_on": date }]
-- ---------------------------------------------------------------------------
create or replace function public.create_purchase(
  p_org            uuid,
  p_client_uuid    uuid,
  p_supplier       uuid,
  p_items          jsonb,
  p_receive        boolean default true,
  p_update_costs   boolean default true,
  p_invoice_number text default null,
  p_invoice_date   date default null,
  p_due_date       date default null,
  p_notes          text default null,
  p_paid_amount    numeric default 0,
  p_method         uuid default null,
  p_from_cash      boolean default false,
  p_session        uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     uuid := gen_random_uuid();
  v_number bigint;
  v_item   jsonb;
  v_qty    numeric(12,3);
  v_cost   numeric(14,2);
  v_total  numeric(14,2) := 0;
  v_dup    public.purchases;
begin
  perform public.require_permission(p_org, 'purchases:manage');
  if p_client_uuid is not null then
    select * into v_dup from public.purchases where org_id = p_org and client_uuid = p_client_uuid;
    if found then
      return jsonb_build_object('id', v_dup.id, 'number', v_dup.number, 'total', v_dup.total, 'duplicate', true);
    end if;
  end if;
  if not exists (select 1 from public.suppliers where id = p_supplier and org_id = p_org) then
    raise exception 'supplier_not_found' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'empty_purchase' using errcode = 'P0001';
  end if;

  v_number := public.next_counter(p_org, 'purchase');
  insert into public.purchases (id, org_id, number, supplier_id, status, invoice_number, invoice_date, due_date, notes, client_uuid)
  values (v_id, p_org, v_number, p_supplier, 'ordered', nullif(btrim(p_invoice_number), ''), p_invoice_date, p_due_date, nullif(btrim(p_notes), ''), p_client_uuid);

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := round((v_item ->> 'quantity')::numeric, 3);
    v_cost := round((v_item ->> 'unit_cost')::numeric, 2);
    if v_qty is null or v_qty <= 0 then
      raise exception 'invalid_quantity' using errcode = 'P0001';
    end if;
    if v_cost is null or v_cost < 0 then
      raise exception 'invalid_amount' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.products where id = (v_item ->> 'product_id')::uuid and org_id = p_org) then
      raise exception 'product_not_found' using errcode = 'P0001';
    end if;
    insert into public.purchase_items (org_id, purchase_id, product_id, quantity, unit_cost, line_total, lot_code, expires_on)
    values (p_org, v_id, (v_item ->> 'product_id')::uuid, v_qty, v_cost, round(v_qty * v_cost, 2),
            nullif(btrim(v_item ->> 'lot_code'), ''), nullif(v_item ->> 'expires_on', '')::date);
    v_total := v_total + round(v_qty * v_cost, 2);
  end loop;

  update public.purchases set total = v_total where id = v_id;

  if p_receive then
    perform public.receive_purchase_items(p_org, v_id, p_update_costs);
    update public.purchases set status = 'received', received_at = now(), received_by = auth.uid() where id = v_id;
  end if;

  if coalesce(p_paid_amount, 0) > 0 then
    if p_paid_amount > v_total then
      raise exception 'payment_exceeds_debt' using errcode = 'P0001';
    end if;
    if p_method is null then
      raise exception 'invalid_payment_method' using errcode = 'P0001';
    end if;
    perform public.apply_supplier_payment(p_org, p_supplier, v_id, p_paid_amount, p_method, p_from_cash, null, p_session);
  end if;

  perform public.log_event(p_org, 'purchase.create', 'purchases', v_id::text, format('Compra #%s por %s', v_number, v_total));
  return jsonb_build_object('id', v_id, 'number', v_number, 'total', v_total, 'duplicate', false);
end;
$$;

create or replace function public.receive_purchase(p_org uuid, p_purchase uuid, p_update_costs boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  perform public.require_permission(p_org, 'purchases:manage');
  select status into v_status from public.purchases where id = p_purchase and org_id = p_org for update;
  if v_status is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_status <> 'ordered' then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  perform public.receive_purchase_items(p_org, p_purchase, p_update_costs);
  update public.purchases set status = 'received', received_at = now(), received_by = auth.uid() where id = p_purchase;
  perform public.log_event(p_org, 'purchase.receive', 'purchases', p_purchase::text, 'Compra recibida');
end;
$$;

create or replace function public.register_supplier_payment(
  p_org uuid, p_purchase uuid, p_amount numeric, p_method uuid, p_from_cash boolean default false, p_notes text default null, p_session uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p  public.purchases;
  v_id uuid;
begin
  perform public.require_permission(p_org, 'purchases:manage');
  select * into v_p from public.purchases where id = p_purchase and org_id = p_org for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_p.status = 'cancelled' then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  if v_p.paid_amount + round(p_amount, 2) > v_p.total then
    raise exception 'payment_exceeds_debt' using errcode = 'P0001';
  end if;
  v_id := public.apply_supplier_payment(p_org, v_p.supplier_id, p_purchase, p_amount, p_method, p_from_cash, p_notes, p_session);
  perform public.log_event(p_org, 'purchase.payment', 'purchases', p_purchase::text, format('Pago de %s a la compra #%s', p_amount, v_p.number));
  return v_id;
end;
$$;

-- Un pedido no recibido y sin pagos se puede cancelar.
create or replace function public.cancel_purchase(p_org uuid, p_purchase uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p public.purchases;
begin
  perform public.require_permission(p_org, 'purchases:manage');
  select * into v_p from public.purchases where id = p_purchase and org_id = p_org for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_p.status <> 'ordered' or v_p.paid_amount > 0 then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  update public.purchases set status = 'cancelled', notes = concat_ws(E'\n', notes, 'Cancelada: ' || btrim(p_reason)) where id = p_purchase;
  perform public.log_event(p_org, 'purchase.cancel', 'purchases', p_purchase::text, btrim(p_reason));
end;
$$;

-- ===== 20261217000007_notifications.sql =====
-- =============================================================================
-- KIOSKO NEXUS — 0007 Centro de notificaciones
-- =============================================================================
-- Las alertas se calculan en la base a partir de datos reales y se resuelven
-- solas cuando la condición desaparece (p. ej. al reponer stock).
-- =============================================================================

alter table public.organizations
  add column notify_kinds text[] not null default array['low_stock', 'out_of_stock', 'expiring', 'expired', 'cash_difference', 'overdue_credit', 'high_expense', 'no_movement'],
  add column notifications_refreshed_at timestamptz;

create table public.notifications (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  kind         text not null check (kind in ('low_stock', 'out_of_stock', 'expiring', 'expired', 'cash_difference', 'overdue_credit', 'high_expense', 'no_movement')),
  severity     text not null check (severity in ('critical', 'warning', 'info')),
  title        text not null,
  body         text,
  entity_type  text,
  entity_id    uuid,
  dedupe_key   text not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  read_at      timestamptz,
  resolved_at  timestamptz
);
create unique index notifications_open_unique on public.notifications (org_id, dedupe_key) where resolved_at is null;
create index notifications_org_open_idx on public.notifications (org_id, created_at desc) where resolved_at is null;

create or replace function public.refresh_notifications(p_org uuid, p_force boolean default false)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_o      public.organizations;
  v_today  date;
  v_open   integer;
begin
  if not public.is_org_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_o from public.organizations where id = p_org for update;
  if not p_force and v_o.notifications_refreshed_at is not null and v_o.notifications_refreshed_at > now() - interval '60 seconds' then
    select count(*) into v_open from public.notifications where org_id = p_org and resolved_at is null;
    return v_open;
  end if;
  v_today := public.org_local_date(p_org, now());

  create temp table if not exists _kn_current (
    kind text, severity text, title text, body text, entity_type text, entity_id uuid, dedupe_key text
  ) on commit drop;
  truncate _kn_current;

  -- Stock agotado / bajo
  insert into _kn_current
  select case when p.stock <= 0 then 'out_of_stock' else 'low_stock' end,
         case when p.stock <= 0 then 'critical' else 'warning' end,
         case when p.stock <= 0 then 'Sin stock: ' || p.name else 'Stock bajo: ' || p.name end,
         format('Quedan %s (mínimo %s).', trim(to_char(p.stock, 'FM999999990.###')), trim(to_char(p.min_stock, 'FM999999990.###'))),
         'product', p.id,
         case when p.stock <= 0 then 'out_of_stock:' else 'low_stock:' end || p.id
  from public.products p
  where p.org_id = p_org and p.active and p.min_stock > 0 and p.stock <= p.min_stock;

  -- Vencimientos (lotes con mercadería)
  insert into _kn_current
  select case when l.expires_on < v_today then 'expired' else 'expiring' end,
         case when l.expires_on < v_today then 'critical' when l.expires_on <= v_today + 3 then 'warning' else 'info' end,
         case when l.expires_on < v_today then 'Vencido: ' else 'Por vencer: ' end || p.name,
         format('%s unidades, vence el %s.', trim(to_char(l.quantity_remaining, 'FM999999990.###')), to_char(l.expires_on, 'DD/MM/YYYY')),
         'product', p.id,
         'lot:' || l.id || ':' || case when l.expires_on < v_today then 'expired' else 'expiring' end
  from public.product_lots l join public.products p on p.id = l.product_id
  where l.org_id = p_org and l.quantity_remaining > 0 and l.expires_on is not null
    and l.expires_on <= v_today + v_o.expiry_warning_days;

  -- Diferencias de caja (cierres de los últimos 7 días fuera de la tolerancia)
  insert into _kn_current
  select 'cash_difference', case when abs(s.difference) > greatest(v_o.cash_diff_tolerance * 5, 1000) then 'critical' else 'warning' end,
         format('Diferencia en el cierre de caja #%s', s.number),
         format('%s %s en el arqueo.', case when s.difference < 0 then 'Faltante de' else 'Sobrante de' end, abs(s.difference)),
         'cash_session', s.id, 'cash_diff:' || s.id
  from public.cash_sessions s
  where s.org_id = p_org and s.status = 'closed' and s.closed_at > now() - interval '7 days'
    and abs(s.difference) > v_o.cash_diff_tolerance;

  -- Fiados vencidos (deuda con ventas fiadas cuyo vencimiento ya pasó)
  insert into _kn_current
  select 'overdue_credit', 'warning', 'Fiado vencido: ' || c.name,
         format('Debe %s. Venció el %s.', c.balance, to_char(min(m.due_on), 'DD/MM/YYYY')),
         'customer', c.id, 'overdue:' || c.id
  from public.customers c join public.customer_movements m on m.customer_id = c.id and m.type = 'sale'
  where c.org_id = p_org and c.balance > 0 and m.due_on < v_today
  group by c.id, c.name, c.balance;

  -- Gastos elevados (egresos de hoy por encima del umbral configurado)
  if v_o.expense_alert_amount is not null then
    insert into _kn_current
    select 'high_expense', 'warning', 'Gasto elevado registrado',
           format('%s: %s', coalesce(f.description, 'Egreso'), f.amount),
           'finance_movement', f.id, 'expense:' || f.id
    from public.finance_movements f
    where f.org_id = p_org and f.kind = 'expense' and f.amount >= v_o.expense_alert_amount
      and f.voided_at is null and f.occurred_on >= v_today - 2;
  end if;

  -- Productos con stock y sin ventas en el período configurado
  insert into _kn_current
  select 'no_movement', 'info', 'Sin ventas: ' || p.name,
         format('No se vende hace más de %s días y tiene %s en stock.', v_o.no_movement_days, trim(to_char(p.stock, 'FM999999990.###'))),
         'product', p.id, 'no_movement:' || p.id
  from public.products p
  where p.org_id = p_org and p.active and p.stock > 0 and p.created_at < now() - make_interval(days => v_o.no_movement_days)
    and not exists (
      select 1 from public.stock_movements m
      where m.product_id = p.id and m.type = 'sale' and m.created_at > now() - make_interval(days => v_o.no_movement_days)
    );

  delete from _kn_current where kind <> all (v_o.notify_kinds);

  -- Resolver las que ya no aplican; actualizar y crear las vigentes
  update public.notifications n set resolved_at = now()
  where n.org_id = p_org and n.resolved_at is null
    and not exists (select 1 from _kn_current c where c.dedupe_key = n.dedupe_key);

  update public.notifications n set title = c.title, body = c.body, severity = c.severity, updated_at = now()
  from _kn_current c
  where n.org_id = p_org and n.resolved_at is null and n.dedupe_key = c.dedupe_key
    and (n.title, n.body, n.severity) is distinct from (c.title, c.body, c.severity);

  insert into public.notifications (org_id, kind, severity, title, body, entity_type, entity_id, dedupe_key)
  select p_org, c.kind, c.severity, c.title, c.body, c.entity_type, c.entity_id, c.dedupe_key
  from _kn_current c
  where not exists (select 1 from public.notifications n where n.org_id = p_org and n.resolved_at is null and n.dedupe_key = c.dedupe_key);

  update public.organizations set notifications_refreshed_at = now() where id = p_org;
  select count(*) into v_open from public.notifications where org_id = p_org and resolved_at is null;
  return v_open;
end;
$$;

create or replace function public.mark_notifications_read(p_org uuid, p_ids uuid[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_org_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.notifications set read_at = now()
  where org_id = p_org and read_at is null and (p_ids is null or id = any (p_ids));
end;
$$;

-- ===== 20261217000008_bootstrap_rls.sql =====
-- =============================================================================
-- KIOSKO NEXUS — 0008 Alta de comercios, Row Level Security y privilegios
-- =============================================================================

-- ---------------------------------------------------------------------------
-- RPC: crear un comercio con su configuración inicial
-- ---------------------------------------------------------------------------
create or replace function public.create_organization(p_name text, p_slug text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_org  uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if (select count(*) from public.organizations where created_by = v_user) >= 5 then
    raise exception 'org_limit' using errcode = 'P0001';
  end if;

  insert into public.organizations (name, slug, created_by)
  values (btrim(p_name), lower(btrim(p_slug)), v_user)
  returning id into v_org;

  insert into public.memberships (org_id, user_id, role) values (v_org, v_user, 'admin');

  insert into public.role_permissions (org_id, role, permission)
  select v_org, d.role, d.permission from public.default_role_permissions() d;

  insert into public.payment_methods (org_id, name, kind, sort_order) values
    (v_org, 'Efectivo', 'cash', 1),
    (v_org, 'Transferencia', 'transfer', 2),
    (v_org, 'Tarjeta de débito', 'card', 3),
    (v_org, 'Tarjeta de crédito', 'card', 4),
    (v_org, 'Billetera virtual / QR', 'other', 5),
    (v_org, 'Fiado (cuenta corriente)', 'account', 6);

  insert into public.finance_categories (org_id, kind, name, system_key) values
    (v_org, 'income', 'Ventas', 'sales'),
    (v_org, 'income', 'Cobros de fiados', 'credit_collection'),
    (v_org, 'income', 'Otros ingresos', 'other_income'),
    (v_org, 'income', 'Ingresos extraordinarios', 'extraordinary_income'),
    (v_org, 'expense', 'Compras de mercadería', 'purchases'),
    (v_org, 'expense', 'Servicios', 'services'),
    (v_org, 'expense', 'Alquiler', 'rent'),
    (v_org, 'expense', 'Gastos operativos', 'operating'),
    (v_org, 'expense', 'Transporte', 'transport'),
    (v_org, 'expense', 'Sueldos', 'salaries'),
    (v_org, 'expense', 'Impuestos y tasas', 'taxes'),
    (v_org, 'expense', 'Otros gastos', 'other_expense');

  insert into public.categories (org_id, name, color) values
    (v_org, 'Golosinas', '#e76624'),
    (v_org, 'Bebidas', '#338ced'),
    (v_org, 'Cigarrillos', '#8b8b8b'),
    (v_org, 'Almacén', '#c9a227'),
    (v_org, 'Lácteos y frescos', '#4fb3d9'),
    (v_org, 'Panificados', '#b5835a'),
    (v_org, 'Limpieza e higiene', '#7c6cf0'),
    (v_org, 'Varios', '#00a888');

  insert into public.cash_registers (org_id, name) values (v_org, 'Caja principal');

  return v_org;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles             enable row level security;
alter table public.organizations        enable row level security;
alter table public.memberships          enable row level security;
alter table public.permissions          enable row level security;
alter table public.role_permissions     enable row level security;
alter table public.org_counters         enable row level security;
alter table public.invitations          enable row level security;
alter table public.audit_logs           enable row level security;
alter table public.categories           enable row level security;
alter table public.suppliers            enable row level security;
alter table public.payment_methods      enable row level security;
alter table public.products             enable row level security;
alter table public.product_suppliers    enable row level security;
alter table public.product_lots         enable row level security;
alter table public.stock_movements      enable row level security;
alter table public.finance_categories   enable row level security;
alter table public.cash_registers       enable row level security;
alter table public.cash_sessions        enable row level security;
alter table public.cash_movements       enable row level security;
alter table public.finance_movements    enable row level security;
alter table public.customers            enable row level security;
alter table public.customer_movements   enable row level security;
alter table public.sales                enable row level security;
alter table public.sale_items           enable row level security;
alter table public.sale_payments        enable row level security;
alter table public.purchases            enable row level security;
alter table public.purchase_items       enable row level security;
alter table public.supplier_payments    enable row level security;
alter table public.notifications        enable row level security;

-- Núcleo
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_org_with(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy organizations_read on public.organizations for select to authenticated using (public.is_org_member(id));
create policy organizations_update on public.organizations for update to authenticated
  using (public.has_permission(id, 'settings:manage')) with check (public.has_permission(id, 'settings:manage'));
create policy organizations_delete on public.organizations for delete to authenticated using (public.has_org_role(id, '{admin}'));

create policy memberships_read on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.is_org_member(org_id));
create policy memberships_update on public.memberships for update to authenticated
  using (public.has_org_role(org_id, '{admin}')) with check (public.has_org_role(org_id, '{admin}'));
create policy memberships_delete on public.memberships for delete to authenticated
  using (public.has_org_role(org_id, '{admin}') or user_id = auth.uid());

create policy permissions_read on public.permissions for select to authenticated using (true);

create policy role_permissions_read on public.role_permissions for select to authenticated using (public.is_org_member(org_id));
create policy role_permissions_insert on public.role_permissions for insert to authenticated with check (public.has_org_role(org_id, '{admin}'));
create policy role_permissions_delete on public.role_permissions for delete to authenticated using (public.has_org_role(org_id, '{admin}'));

create policy invitations_read on public.invitations for select to authenticated using (public.has_org_role(org_id, '{admin}'));
create policy invitations_insert on public.invitations for insert to authenticated with check (public.has_org_role(org_id, '{admin}'));
create policy invitations_delete on public.invitations for delete to authenticated using (public.has_org_role(org_id, '{admin}'));

create policy audit_logs_read on public.audit_logs for select to authenticated using (public.has_permission(org_id, 'audit:view'));

-- Catálogo
create policy categories_read on public.categories for select to authenticated using (public.is_org_member(org_id));
create policy categories_insert on public.categories for insert to authenticated with check (public.has_permission(org_id, 'products:manage'));
create policy categories_update on public.categories for update to authenticated
  using (public.has_permission(org_id, 'products:manage')) with check (public.has_permission(org_id, 'products:manage'));
create policy categories_delete on public.categories for delete to authenticated using (public.has_permission(org_id, 'products:manage'));

create policy suppliers_read on public.suppliers for select to authenticated using (public.is_org_member(org_id));
create policy suppliers_insert on public.suppliers for insert to authenticated with check (public.has_permission(org_id, 'suppliers:manage'));
create policy suppliers_update on public.suppliers for update to authenticated
  using (public.has_permission(org_id, 'suppliers:manage')) with check (public.has_permission(org_id, 'suppliers:manage'));
create policy suppliers_delete on public.suppliers for delete to authenticated using (public.has_permission(org_id, 'suppliers:manage'));

create policy payment_methods_read on public.payment_methods for select to authenticated using (public.is_org_member(org_id));
create policy payment_methods_insert on public.payment_methods for insert to authenticated with check (public.has_permission(org_id, 'settings:manage'));
create policy payment_methods_update on public.payment_methods for update to authenticated
  using (public.has_permission(org_id, 'settings:manage')) with check (public.has_permission(org_id, 'settings:manage'));

create policy products_read on public.products for select to authenticated using (public.is_org_member(org_id));
create policy products_insert on public.products for insert to authenticated with check (public.has_permission(org_id, 'products:manage'));
create policy products_update on public.products for update to authenticated
  using (public.has_permission(org_id, 'products:manage')) with check (public.has_permission(org_id, 'products:manage'));
create policy products_delete on public.products for delete to authenticated using (public.has_permission(org_id, 'products:manage'));

create policy product_suppliers_read on public.product_suppliers for select to authenticated using (public.is_org_member(org_id));
create policy product_lots_read on public.product_lots for select to authenticated using (public.is_org_member(org_id));
create policy stock_movements_read on public.stock_movements for select to authenticated using (public.is_org_member(org_id));

-- Finanzas y caja (escritura solo por RPC)
create policy finance_categories_read on public.finance_categories for select to authenticated using (public.is_org_member(org_id));
create policy finance_categories_insert on public.finance_categories for insert to authenticated
  with check (public.has_permission(org_id, 'finance:manage') and system_key is null);
create policy finance_categories_update on public.finance_categories for update to authenticated
  using (public.has_permission(org_id, 'finance:manage')) with check (public.has_permission(org_id, 'finance:manage'));
create policy finance_categories_delete on public.finance_categories for delete to authenticated
  using (public.has_permission(org_id, 'finance:manage') and system_key is null);

create policy cash_registers_read on public.cash_registers for select to authenticated using (public.is_org_member(org_id));
create policy cash_registers_insert on public.cash_registers for insert to authenticated with check (public.has_permission(org_id, 'settings:manage'));
create policy cash_registers_update on public.cash_registers for update to authenticated
  using (public.has_permission(org_id, 'settings:manage')) with check (public.has_permission(org_id, 'settings:manage'));

create policy cash_sessions_read on public.cash_sessions for select to authenticated using (public.is_org_member(org_id));
create policy cash_movements_read on public.cash_movements for select to authenticated
  using (public.has_permission(org_id, 'cash:operate') or public.has_permission(org_id, 'cash:history'));
create policy finance_movements_read on public.finance_movements for select to authenticated using (public.has_permission(org_id, 'finance:view'));

-- Clientes y fiados
create policy customers_read on public.customers for select to authenticated using (public.is_org_member(org_id));
create policy customers_insert on public.customers for insert to authenticated with check (public.has_permission(org_id, 'customers:manage'));
create policy customers_update on public.customers for update to authenticated
  using (public.has_permission(org_id, 'customers:manage')) with check (public.has_permission(org_id, 'customers:manage'));
create policy customer_movements_read on public.customer_movements for select to authenticated using (public.is_org_member(org_id));

-- Ventas: quien no tiene "ver todas" solo ve las propias
create policy sales_read on public.sales for select to authenticated
  using (public.has_permission(org_id, 'sales:view_all') or (created_by = auth.uid() and public.is_org_member(org_id)));
create policy sale_items_read on public.sale_items for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id));
create policy sale_payments_read on public.sale_payments for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id));

-- Compras
create policy purchases_read on public.purchases for select to authenticated
  using (public.has_permission(org_id, 'purchases:manage') or public.has_permission(org_id, 'finance:view'));
create policy purchase_items_read on public.purchase_items for select to authenticated
  using (exists (select 1 from public.purchases p where p.id = purchase_id));
create policy supplier_payments_read on public.supplier_payments for select to authenticated
  using (public.has_permission(org_id, 'purchases:manage') or public.has_permission(org_id, 'finance:view'));

create policy notifications_read on public.notifications for select to authenticated using (public.is_org_member(org_id));

-- ---------------------------------------------------------------------------
-- Privilegios: lo que no se otorga explícitamente no se puede hacer.
-- Las tablas transaccionales son de solo lectura para los usuarios: se
-- escriben exclusivamente con las funciones de negocio (SECURITY DEFINER).
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
revoke select on public.org_counters from authenticated;

grant update (full_name) on public.profiles to authenticated;
grant update (name, legal_name, tax_id, address, phone, timezone, receipt_footer, allow_negative_stock, expiry_warning_days,
              no_movement_days, credit_due_days, expense_alert_amount, cash_diff_tolerance, notify_kinds)
  on public.organizations to authenticated;
grant delete on public.organizations to authenticated;
grant update (role, active), delete on public.memberships to authenticated;
grant insert, delete on public.role_permissions to authenticated;
grant insert (org_id, email, role, invited_by), delete on public.invitations to authenticated;
grant insert, update, delete on public.categories to authenticated;
grant insert, update, delete on public.suppliers to authenticated;
grant insert (org_id, name, kind, active, sort_order), update (name, active, sort_order) on public.payment_methods to authenticated;
-- products.stock no es editable: cambia solo con movimientos de inventario.
grant insert (org_id, code, barcode, name, category_id, brand, description, image_url, unit, cost_price, sale_price, min_stock, supplier_id, tracks_expiry, active),
      update (code, barcode, name, category_id, brand, description, image_url, unit, cost_price, sale_price, min_stock, supplier_id, tracks_expiry, active),
      delete
  on public.products to authenticated;
grant insert (org_id, kind, name), update (name), delete on public.finance_categories to authenticated;
grant insert (org_id, name, active), update (name, active) on public.cash_registers to authenticated;
-- customers.balance no es editable: cambia solo con la cuenta corriente.
grant insert (org_id, name, phone, email, document, address, notes, credit_limit, due_days, active),
      update (name, phone, email, document, address, notes, credit_limit, due_days, active)
  on public.customers to authenticated;

-- Funciones: nadie las ejecuta salvo que se otorgue (las internas quedan privadas).
alter default privileges in schema public revoke execute on functions from public;
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.is_org_member(uuid),
  public.has_org_role(uuid, public.app_role[]),
  public.has_permission(uuid, text),
  public.shares_org_with(uuid),
  public.cash_expected(uuid),
  public.create_organization(text, text),
  public.accept_invitation(uuid),
  public.adjust_stock(uuid, uuid, text, numeric, text, numeric, text, date, uuid),
  public.open_cash_session(uuid, uuid, numeric, text),
  public.register_cash_movement(uuid, uuid, text, numeric, text, uuid),
  public.record_finance_movement(uuid, text, uuid, numeric, uuid, date, text, boolean, uuid),
  public.void_finance_movement(uuid, uuid, text),
  public.close_cash_session(uuid, uuid, numeric, text),
  public.create_sale(uuid, uuid, jsonb, jsonb, numeric, uuid, text, uuid),
  public.cancel_sale(uuid, uuid, text, uuid),
  public.register_customer_payment(uuid, uuid, numeric, uuid, text, uuid, uuid),
  public.create_purchase(uuid, uuid, uuid, jsonb, boolean, boolean, text, date, date, text, numeric, uuid, boolean, uuid),
  public.receive_purchase(uuid, uuid, boolean),
  public.register_supplier_payment(uuid, uuid, numeric, uuid, boolean, text, uuid),
  public.cancel_purchase(uuid, uuid, text),
  public.refresh_notifications(uuid, boolean),
  public.mark_notifications_read(uuid, uuid[])
to authenticated;

-- ===== 20261217000009_reports.sql =====
-- =============================================================================
-- KIOSKO NEXUS — 0009 Indicadores y reportes (calculados en la base)
-- =============================================================================
-- Definiciones (iguales en toda la app):
--   Facturación     = total de ventas completadas (sin anuladas).
--   Costo de ventas = Σ cantidad × costo al momento de la venta.
--   Ganancia bruta  = Facturación − Costo de ventas.
--   Egresos         = egresos netos de finanzas (sin anulados).
--   Resultado operativo estimado = Ganancia bruta − Egresos operativos
--                     (los pagos de mercadería no se restan: ya están en el costo de ventas).
-- =============================================================================

create or replace function public.sales_report(p_org uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz      text;
  v_result  jsonb;
begin
  if auth.uid() is null or not (public.has_permission(p_org, 'dashboard:view') or public.has_permission(p_org, 'stats:view')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 3660 then
    raise exception 'invalid_range' using errcode = 'P0001';
  end if;
  select timezone into v_tz from public.organizations where id = p_org;

  with s as (
    select * from public.sales where org_id = p_org and status = 'completed' and local_date between p_from and p_to
  ),
  items as (
    select i.* from public.sale_items i join s on s.id = i.sale_id
  ),
  fin as (
    select f.kind, f.amount, c.system_key, c.name as category
    from public.finance_movements f join public.finance_categories c on c.id = f.category_id
    where f.org_id = p_org and f.occurred_on between p_from and p_to
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'sales_total',   (select coalesce(sum(total), 0) from s),
    'sales_count',   (select count(*) from s),
    'avg_ticket',    (select coalesce(round(avg(total), 2), 0) from s),
    'cost_total',    (select coalesce(sum(cost_total), 0) from s),
    'gross_profit',  (select coalesce(sum(gross_profit), 0) from s),
    'discount_total',(select coalesce(sum(discount_total), 0) from s),
    'items_sold',    (select coalesce(sum(items_count), 0) from s),
    'cancelled_count', (select count(*) from public.sales where org_id = p_org and status = 'cancelled' and local_date between p_from and p_to),
    'income_total',  (select coalesce(sum(amount), 0) from fin where kind = 'income'),
    'expense_total', (select coalesce(sum(amount), 0) from fin where kind = 'expense'),
    'operating_expense_total', (select coalesce(sum(amount), 0) from fin where kind = 'expense' and system_key is distinct from 'purchases'),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('date', d, 'total', total, 'count', n, 'profit', profit) order by d) from (
        select g::date d,
               coalesce(sum(s.total), 0) total, count(s.id) n, coalesce(sum(s.gross_profit), 0) profit
        from generate_series(p_from, p_to, interval '1 day') g
        left join s on s.local_date = g::date
        group by g) t), '[]'::jsonb),
    'by_hour', coalesce((select jsonb_agg(jsonb_build_object('hour', h, 'total', total, 'count', n) order by h) from (
        select extract(hour from s.created_at at time zone v_tz)::int h, sum(s.total) total, count(*) n
        from s group by 1) t), '[]'::jsonb),
    'by_weekday', coalesce((select jsonb_agg(jsonb_build_object('dow', dow, 'total', total, 'count', n) order by dow) from (
        select extract(isodow from s.local_date)::int dow, sum(s.total) total, count(*) n
        from s group by 1) t), '[]'::jsonb),
    'by_method', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'kind', kind, 'total', total, 'count', n) order by total desc) from (
        select pm.name, pm.kind, sum(sp.amount) total, count(distinct sp.sale_id) n
        from public.sale_payments sp join s on s.id = sp.sale_id join public.payment_methods pm on pm.id = sp.payment_method_id
        group by pm.name, pm.kind) t), '[]'::jsonb),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'total', total, 'profit', profit) order by total desc) from (
        select coalesce(c.name, case when i.product_id is null then 'Varios (sin producto)' else 'Sin categoría' end) name,
               sum(i.line_total) total, sum(i.line_total - round(i.quantity * i.unit_cost, 2)) profit
        from items i left join public.products p on p.id = i.product_id left join public.categories c on c.id = p.category_id
        group by 1) t), '[]'::jsonb),
    'top_products', coalesce((select jsonb_agg(jsonb_build_object('id', product_id, 'name', name, 'quantity', qty, 'total', total, 'profit', profit) order by total desc) from (
        select i.product_id, max(i.description) name, sum(i.quantity) qty, sum(i.line_total) total,
               sum(i.line_total - round(i.quantity * i.unit_cost, 2)) profit
        from items i where i.product_id is not null
        group by i.product_id order by sum(i.line_total) desc limit 10) t), '[]'::jsonb),
    'expenses_by_category', coalesce((select jsonb_agg(jsonb_build_object('name', category, 'total', total) order by total desc) from (
        select category, sum(amount) total from fin where kind = 'expense' group by category having sum(amount) <> 0) t), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

grant execute on function public.sales_report(uuid, date, date) to authenticated;

-- ===== 20261217000010_inventory_overview.sql =====
-- KIOSKO NEXUS · 0010 · Panorama de inventario
--
-- Una sola consulta con el estado real del stock, usada por el dashboard, la
-- pantalla de inventario y el asistente NEXUS AI:
--   · productos con stock bajo o agotados (stock <= stock mínimo),
--   · lotes vencidos o por vencer (según expiry_warning_days del comercio),
--   · productos con stock y sin ventas en no_movement_days,
--   · valorización del stock a costo y a precio de venta.
-- PostgREST no puede comparar dos columnas (stock <= min_stock), por eso vive acá.
-- La valorización a costo solo se devuelve a quien tiene products:view_cost.

create or replace function public.inventory_overview(p_org uuid, p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_o        public.organizations;
  v_today    date;
  v_cost     boolean;
  v_limit    integer := least(greatest(coalesce(p_limit, 50), 1), 500);
  v_result   jsonb;
begin
  if not public.is_org_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_o from public.organizations where id = p_org;
  v_today := public.org_local_date(p_org, now());
  v_cost := public.has_permission(p_org, 'products:view_cost');

  select jsonb_build_object(
    'today', v_today,
    'expiry_warning_days', v_o.expiry_warning_days,
    'no_movement_days', v_o.no_movement_days,
    'active_products', (select count(*) from public.products where org_id = p_org and active),
    'low_stock_count', (select count(*) from public.products where org_id = p_org and active and stock > 0 and stock <= min_stock),
    'out_of_stock_count', (select count(*) from public.products where org_id = p_org and active and stock <= 0),
    'stock_units', (select coalesce(sum(stock), 0) from public.products where org_id = p_org and active and stock > 0),
    'stock_value_sale', (select coalesce(round(sum(stock * sale_price), 2), 0) from public.products where org_id = p_org and active and stock > 0),
    'stock_value_cost', case when v_cost then (select coalesce(round(sum(stock * cost_price), 2), 0) from public.products where org_id = p_org and active and stock > 0) end,
    'low_stock', coalesce((
      select jsonb_agg(x order by x.stock, x.name)
      from (
        select p.id, p.name, p.code, p.unit, p.stock, p.min_stock, p.tracks_expiry, s.name as supplier
        from public.products p left join public.suppliers s on s.id = p.supplier_id
        where p.org_id = p_org and p.active and p.stock <= p.min_stock and (p.min_stock > 0 or p.stock <= 0)
        order by p.stock, p.name
        limit v_limit
      ) x
    ), '[]'::jsonb),
    'expiring', coalesce((
      select jsonb_agg(x order by x.expires_on, x.name)
      from (
        select l.id as lot_id, p.id, p.name, p.unit, l.lot_code, l.expires_on, l.quantity_remaining as quantity,
               (l.expires_on - v_today) as days_left
        from public.product_lots l join public.products p on p.id = l.product_id
        where l.org_id = p_org and l.quantity_remaining > 0 and l.expires_on is not null
          and l.expires_on <= v_today + v_o.expiry_warning_days
        order by l.expires_on, p.name
        limit v_limit
      ) x
    ), '[]'::jsonb),
    'no_movement', coalesce((
      select jsonb_agg(x order by x.last_sale nulls first, x.name)
      from (
        select p.id, p.name, p.unit, p.stock,
               (select max(m.created_at) from public.stock_movements m where m.product_id = p.id and m.type = 'sale') as last_sale
        from public.products p
        where p.org_id = p_org and p.active and p.stock > 0
          and p.created_at < now() - make_interval(days => v_o.no_movement_days)
          and not exists (
            select 1 from public.stock_movements m
            where m.product_id = p.id and m.type = 'sale' and m.created_at > now() - make_interval(days => v_o.no_movement_days)
          )
        order by p.name
        limit v_limit
      ) x
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

revoke execute on function public.inventory_overview(uuid, integer) from public, anon;
grant execute on function public.inventory_overview(uuid, integer) to authenticated;
