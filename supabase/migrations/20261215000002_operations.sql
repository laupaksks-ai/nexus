-- =============================================================================
-- NEXUS REPAIR 2.0 — 0002 Operación
-- Clientes (CRM), dispositivos, órdenes de reparación, historial de estados,
-- fotos, repuestos usados, inventario (categorías, proveedores, productos,
-- movimientos, compras) y garantías.
--
-- Reglas
--   * products.stock / avg_cost y los importes derivados de una orden NO se
--     pueden actualizar directamente: solo cambian a través de las funciones
--     transaccionales de este archivo, que bloquean la fila y registran el
--     movimiento (stock_movements es inmutable).
--   * El estado de una orden solo cambia con change_repair_status() /
--     cancel_repair_order(), que dejan historial.
--   * No existe ningún campo para contraseñas o patrones de desbloqueo.
-- =============================================================================

create extension if not exists pg_trgm with schema extensions;
-- Supabase ya lo concede; se repite para que la migración sea portable.
grant usage on schema extensions to authenticated;

-- ---------------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------------
/**
 * Teléfono normalizado (formato nacional argentino de 10 dígitos: área + número)
 * para búsquedas y detección de duplicados. Quita el prefijo internacional
 * (00/54), el 9 de celulares, el 0 de larga distancia y el 15 que sigue al
 * código de área: "0351 15 555-1234" y "+54 9 351 555-1234" → "3515551234".
 * Mantener en sincronía con normalizePhone() en src/lib/phone.ts.
 */
create or replace function public.normalize_phone(p_phone text)
returns text language plpgsql immutable set search_path = '' as $$
declare d text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if d like '00%' then d := substr(d, 3); end if;
  if length(d) > 10 and d like '54%' then
    d := substr(d, 3);
    if length(d) > 10 and d like '9%' then d := substr(d, 2); end if;
  end if;
  if d like '0%' then d := substr(d, 2); end if;
  if length(d) = 12 then
    if substr(d, 3, 2) = '15' then d := substr(d, 1, 2) || substr(d, 5);
    elsif substr(d, 4, 2) = '15' then d := substr(d, 1, 3) || substr(d, 6);
    elsif substr(d, 5, 2) = '15' then d := substr(d, 1, 4) || substr(d, 7);
    end if;
  end if;
  return nullif(right(d, 10), '');
end;
$$;

/** Texto sin acentos y en minúsculas para búsquedas. */
create or replace function public.search_text(p text)
returns text language sql immutable set search_path = '' as $$
  select lower(translate(coalesce(p, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'));
$$;

-- ---------------------------------------------------------------------------
-- Clientes
-- ---------------------------------------------------------------------------
create table public.customers (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants (id) on delete cascade,
  full_name            text not null check (char_length(full_name) between 2 and 120),
  phone                text check (char_length(phone) <= 40),
  phone_normalized     text generated always as (public.normalize_phone(phone)) stored,
  email                text check (char_length(email) <= 120),
  document_id          text check (char_length(document_id) <= 20),
  notes                text check (char_length(notes) <= 2000),
  tags                 text[] not null default '{}',
  segment              text not null default 'regular' check (segment in ('regular', 'frequent', 'vip', 'business', 'problematic')),
  contact_preference   text not null default 'whatsapp' check (contact_preference in ('whatsapp', 'phone', 'email', 'none')),
  marketing_consent    boolean not null default false,
  marketing_consent_at timestamptz,
  referred_by          uuid references public.customers (id) on delete set null,
  search               text generated always as (public.search_text(full_name || ' ' || coalesce(phone, '') || ' ' || coalesce(email, ''))) stored,
  archived_at          timestamptz,
  created_by           uuid references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint customers_not_self_referred check (referred_by is null or referred_by <> id)
);
create index customers_tenant_idx on public.customers (tenant_id, created_at desc);
create index customers_phone_idx on public.customers (tenant_id, phone_normalized);
create index customers_search_idx on public.customers using gin (search extensions.gin_trgm_ops);
create trigger customers_updated_at before update on public.customers
  for each row execute function public.set_updated_at();

create or replace function public.customers_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  elsif new.tenant_id <> old.tenant_id then
    raise exception 'tenant_immutable';
  end if;
  if new.marketing_consent and (tg_op = 'INSERT' or not old.marketing_consent) then
    new.marketing_consent_at := now();
  elsif not new.marketing_consent then
    new.marketing_consent_at := null;
  end if;
  if new.referred_by is not null and not exists (select 1 from public.customers c where c.id = new.referred_by and c.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  return new;
end;
$$;
create trigger customers_before_write before insert or update on public.customers
  for each row execute function public.customers_before_write();

/**
 * Posibles duplicados: mismo teléfono, mismo correo o nombre muy parecido.
 * Corre con los permisos del usuario (RLS), así que solo ve su negocio.
 */
create or replace function public.find_customer_duplicates(p_tenant uuid, p_name text, p_phone text, p_email text default null, p_exclude uuid default null)
returns table (id uuid, full_name text, phone text, email text, reason text, score real)
language sql stable set search_path = '' as $$
  select c.id, c.full_name, c.phone, c.email,
    case
      when public.normalize_phone(p_phone) is not null and c.phone_normalized = public.normalize_phone(p_phone) then 'phone'
      when nullif(trim(p_email), '') is not null and lower(c.email) = lower(trim(p_email)) then 'email'
      else 'name'
    end,
    extensions.similarity(public.search_text(c.full_name), public.search_text(p_name))
  from public.customers c
  where c.tenant_id = p_tenant and c.archived_at is null and (p_exclude is null or c.id <> p_exclude)
    and (
      (public.normalize_phone(p_phone) is not null and c.phone_normalized = public.normalize_phone(p_phone))
      or (nullif(trim(p_email), '') is not null and lower(c.email) = lower(trim(p_email)))
      or extensions.similarity(public.search_text(c.full_name), public.search_text(p_name)) >= 0.55
    )
  order by 6 desc
  limit 5;
$$;

-- ---------------------------------------------------------------------------
-- Dispositivos
-- El IMEI y el número de serie son datos sensibles y opcionales.
-- ---------------------------------------------------------------------------
create table public.devices (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants (id) on delete cascade,
  customer_id    uuid not null references public.customers (id) on delete cascade,
  brand          text not null check (char_length(brand) between 1 and 60),
  model          text not null check (char_length(model) between 1 and 80),
  color          text check (char_length(color) <= 40),
  imei           text check (imei ~ '^[0-9]{14,16}$'),
  serial_number  text check (char_length(serial_number) <= 60),
  notes          text check (char_length(notes) <= 1000),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index devices_customer_idx on public.devices (tenant_id, customer_id);
create index devices_imei_idx on public.devices (tenant_id, imei) where imei is not null;
create trigger devices_updated_at before update on public.devices
  for each row execute function public.set_updated_at();

/** Garantiza que las referencias apunten a filas del mismo tenant. */
create or replace function public.devices_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.tenant_id <> old.tenant_id then raise exception 'tenant_immutable'; end if;
  if not exists (select 1 from public.customers c where c.id = new.customer_id and c.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  return new;
end;
$$;
create trigger devices_before_write before insert or update on public.devices
  for each row execute function public.devices_before_write();

-- ---------------------------------------------------------------------------
-- Inventario: categorías, proveedores, productos y movimientos
-- ---------------------------------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 60),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  unique (tenant_id, name)
);

create table public.suppliers (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 120),
  contact_name text check (char_length(contact_name) <= 120),
  phone       text check (char_length(phone) <= 40),
  email       text check (char_length(email) <= 120),
  notes       text check (char_length(notes) <= 1000),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, name)
);
create trigger suppliers_updated_at before update on public.suppliers
  for each row execute function public.set_updated_at();

create table public.products (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants (id) on delete cascade,
  sku                text check (char_length(sku) between 1 and 40),
  name               text not null check (char_length(name) between 2 and 160),
  category_id        uuid references public.categories (id) on delete set null,
  compatible_brand   text check (char_length(compatible_brand) <= 60),
  compatible_model   text check (char_length(compatible_model) <= 120),
  supplier_id        uuid references public.suppliers (id) on delete set null,
  purchase_price     numeric(12, 2) not null default 0 check (purchase_price >= 0), -- último precio de compra
  avg_cost           numeric(12, 2) not null default 0 check (avg_cost >= 0),       -- costo promedio ponderado
  sale_price         numeric(12, 2) not null default 0 check (sale_price >= 0),
  stock              numeric(12, 2) not null default 0 check (stock >= 0),
  min_stock          numeric(12, 2) not null default 0 check (min_stock >= 0),
  location           text check (char_length(location) <= 60),
  is_active          boolean not null default true,
  search             text generated always as (public.search_text(name || ' ' || coalesce(sku, '') || ' ' || coalesce(compatible_brand, '') || ' ' || coalesce(compatible_model, ''))) stored,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create unique index products_sku_idx on public.products (tenant_id, lower(sku)) where sku is not null;
create index products_tenant_idx on public.products (tenant_id, name);
create index products_search_idx on public.products using gin (search extensions.gin_trgm_ops);
create index products_low_stock_idx on public.products (tenant_id) where is_active and stock <= min_stock;
create trigger products_updated_at before update on public.products
  for each row execute function public.set_updated_at();

create or replace function public.products_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.tenant_id <> old.tenant_id then raise exception 'tenant_immutable'; end if;
  if new.category_id is not null and not exists (select 1 from public.categories c where c.id = new.category_id and c.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if new.supplier_id is not null and not exists (select 1 from public.suppliers s where s.id = new.supplier_id and s.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if tg_op = 'INSERT' then
    -- El costo promedio inicial es el precio de compra informado.
    new.avg_cost := new.purchase_price;
  end if;
  return new;
end;
$$;
create trigger products_before_write before insert or update on public.products
  for each row execute function public.products_before_write();

create table public.stock_movements (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants (id) on delete cascade,
  product_id      uuid not null references public.products (id) on delete cascade,
  kind            text not null check (kind in ('initial', 'purchase', 'sale', 'sale_return', 'repair_use', 'repair_return', 'adjustment')),
  quantity        numeric(12, 2) not null check (quantity <> 0), -- positivo entra, negativo sale
  unit_cost       numeric(12, 2) not null default 0,
  balance_after   numeric(12, 2) not null,
  reference_type  text check (reference_type in ('repair_part', 'purchase', 'sale')),
  reference_id    uuid,
  note            text check (char_length(note) <= 300),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);
create index stock_movements_product_idx on public.stock_movements (tenant_id, product_id, created_at desc);

/**
 * Núcleo de stock (uso interno). Bloquea el producto, valida que no quede
 * negativo, actualiza el costo promedio en entradas con costo, y registra
 * el movimiento. Devuelve el id del movimiento.
 */
create or replace function public.apply_stock_movement(
  p_product uuid, p_kind text, p_quantity numeric, p_unit_cost numeric, p_ref_type text, p_ref_id uuid, p_note text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_p public.products%rowtype;
  v_new numeric;
  v_cost numeric;
  v_id uuid;
begin
  select * into v_p from public.products where id = p_product for update;
  if not found then raise exception 'not_found'; end if;
  v_new := v_p.stock + p_quantity;
  if v_new < 0 then raise exception 'insufficient_stock'; end if;
  v_cost := coalesce(p_unit_cost, v_p.avg_cost);

  if p_quantity > 0 and p_kind in ('purchase', 'adjustment', 'initial') and p_unit_cost is not null then
    update public.products set
      avg_cost = round(((greatest(v_p.stock, 0) * v_p.avg_cost) + (p_quantity * p_unit_cost)) / nullif(greatest(v_p.stock, 0) + p_quantity, 0), 2),
      purchase_price = case when p_kind = 'purchase' then p_unit_cost else purchase_price end,
      stock = v_new
    where id = p_product;
  else
    update public.products set stock = v_new where id = p_product;
  end if;

  insert into public.stock_movements (tenant_id, product_id, kind, quantity, unit_cost, balance_after, reference_type, reference_id, note, created_by)
  values (v_p.tenant_id, p_product, p_kind, p_quantity, v_cost, v_new, p_ref_type, p_ref_id, left(p_note, 300), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

/** Stock inicial al crear un producto: queda como movimiento 'initial'. */
create or replace function public.products_initial_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.stock > 0 then
    insert into public.stock_movements (tenant_id, product_id, kind, quantity, unit_cost, balance_after, note, created_by)
    values (new.tenant_id, new.id, 'initial', new.stock, new.avg_cost, new.stock, 'Stock inicial', auth.uid());
  end if;
  return new;
end;
$$;
create trigger products_initial_stock after insert on public.products
  for each row execute function public.products_initial_stock();

/** Ajuste manual de stock (conteo físico, rotura, pérdida…). */
create or replace function public.adjust_stock(p_product uuid, p_quantity numeric, p_note text, p_unit_cost numeric default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.products where id = p_product;
  if v_tenant is null then raise exception 'not_found'; end if;
  perform public.assert_can(v_tenant, 'inventory:adjust');
  if p_quantity = 0 then raise exception 'invalid_quantity'; end if;
  if char_length(trim(coalesce(p_note, ''))) < 3 then raise exception 'reason_required'; end if;
  return public.apply_stock_movement(p_product, 'adjustment', p_quantity, p_unit_cost, null, null, p_note);
end;
$$;

-- Compras a proveedores (la función que las registra está en 0003, porque
-- genera el egreso correspondiente).
create table public.purchases (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id) on delete cascade,
  number        text not null,
  supplier_id   uuid references public.suppliers (id) on delete set null,
  purchased_at  date not null default current_date,
  invoice_ref   text check (char_length(invoice_ref) <= 60),
  total         numeric(12, 2) not null default 0 check (total >= 0),
  notes         text check (char_length(notes) <= 1000),
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (tenant_id, number)
);
create index purchases_tenant_idx on public.purchases (tenant_id, purchased_at desc);

create table public.purchase_items (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id) on delete cascade,
  purchase_id  uuid not null references public.purchases (id) on delete cascade,
  product_id   uuid not null references public.products (id) on delete restrict,
  quantity     numeric(12, 2) not null check (quantity > 0),
  unit_cost    numeric(12, 2) not null check (unit_cost >= 0)
);
create index purchase_items_purchase_idx on public.purchase_items (purchase_id);
create index purchase_items_product_idx on public.purchase_items (tenant_id, product_id);

-- ---------------------------------------------------------------------------
-- Garantías: políticas por negocio y tipo de servicio
-- ---------------------------------------------------------------------------
create table public.warranty_policies (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id) on delete cascade,
  name          text not null check (char_length(name) between 2 and 80),
  service_type  text check (char_length(service_type) <= 80),
  days          integer not null check (days between 0 and 1095),
  conditions    text check (char_length(conditions) <= 4000),
  is_default    boolean not null default false,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, name)
);
create unique index warranty_policies_default on public.warranty_policies (tenant_id) where is_default;
create trigger warranty_policies_updated_at before update on public.warranty_policies
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Órdenes de reparación
-- ---------------------------------------------------------------------------
create table public.repair_orders (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants (id) on delete cascade,
  seq                    bigint not null,
  order_number           text not null,
  customer_id            uuid not null references public.customers (id) on delete restrict,
  device_id              uuid not null references public.devices (id) on delete restrict,
  contact_phone          text check (char_length(contact_phone) <= 40),
  status                 text not null default 'received' check (status in (
                           'received', 'diagnosing', 'quote_sent', 'awaiting_approval', 'awaiting_parts',
                           'repairing', 'testing', 'ready', 'delivered', 'canceled')),
  intake_condition       text check (char_length(intake_condition) <= 2000),
  accessories            text check (char_length(accessories) <= 300),
  reported_issue         text not null check (char_length(reported_issue) between 2 and 2000),
  diagnosis              text check (char_length(diagnosis) <= 4000),
  work_performed         text check (char_length(work_performed) <= 4000),
  service_type           text check (char_length(service_type) <= 80),
  labor_cost             numeric(12, 2) not null default 0 check (labor_cost >= 0),
  parts_cost             numeric(12, 2) not null default 0 check (parts_cost >= 0), -- derivado de repair_parts
  quoted_price           numeric(12, 2) check (quoted_price >= 0),
  final_price            numeric(12, 2) check (final_price >= 0),
  amount_paid            numeric(12, 2) not null default 0 check (amount_paid >= 0), -- derivado de payments (0003)
  technician_id          uuid references auth.users (id) on delete set null,
  received_at            timestamptz not null default now(),
  estimated_delivery_at  timestamptz,
  delivered_at           timestamptz,
  quote_approved_at      timestamptz,
  customer_accepted_at   timestamptz, -- aceptación de condiciones en la recepción
  delivered_with_debt_by uuid references auth.users (id) on delete set null,
  canceled_reason        text check (char_length(canceled_reason) <= 500),
  warranty_policy_id     uuid references public.warranty_policies (id) on delete set null,
  warranty_days          integer not null default 0 check (warranty_days between 0 and 1095),
  notes                  text check (char_length(notes) <= 4000),
  created_by             uuid references auth.users (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (tenant_id, seq),
  unique (tenant_id, order_number)
);
create index repair_orders_tenant_status_idx on public.repair_orders (tenant_id, status, received_at desc);
create index repair_orders_customer_idx on public.repair_orders (tenant_id, customer_id, received_at desc);
create index repair_orders_received_idx on public.repair_orders (tenant_id, received_at desc);
create index repair_orders_delivered_idx on public.repair_orders (tenant_id, delivered_at) where delivered_at is not null;
create index repair_orders_technician_idx on public.repair_orders (tenant_id, technician_id) where technician_id is not null;
create trigger repair_orders_updated_at before update on public.repair_orders
  for each row execute function public.set_updated_at();

/** Importe que se le cobra al cliente: final si existe, si no, el presupuesto. */
create or replace function public.repair_total(o public.repair_orders)
returns numeric language sql immutable set search_path = '' as $$
  select coalesce(o.final_price, o.quoted_price, 0);
$$;

create or replace function public.repair_orders_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.tenant_id <> old.tenant_id or new.seq <> old.seq or new.order_number <> old.order_number then
      raise exception 'tenant_immutable';
    end if;
    -- Una orden cerrada solo admite cambios en las observaciones.
    if old.status in ('delivered', 'canceled') and current_user = 'authenticated' and (
      new.final_price is distinct from old.final_price or new.quoted_price is distinct from old.quoted_price
      or new.labor_cost is distinct from old.labor_cost or new.customer_id is distinct from old.customer_id
      or new.device_id is distinct from old.device_id or new.diagnosis is distinct from old.diagnosis
      or new.work_performed is distinct from old.work_performed or new.warranty_days is distinct from old.warranty_days
    ) then
      raise exception 'repair_locked';
    end if;
  end if;
  if not exists (select 1 from public.customers c where c.id = new.customer_id and c.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if not exists (select 1 from public.devices d where d.id = new.device_id and d.tenant_id = new.tenant_id and d.customer_id = new.customer_id) then
    raise exception 'invalid_reference';
  end if;
  if new.technician_id is not null and not exists (
    select 1 from public.tenant_members m where m.tenant_id = new.tenant_id and m.user_id = new.technician_id
  ) then
    raise exception 'invalid_reference';
  end if;
  if new.warranty_policy_id is not null and not exists (
    select 1 from public.warranty_policies w where w.id = new.warranty_policy_id and w.tenant_id = new.tenant_id
  ) then
    raise exception 'invalid_reference';
  end if;
  return new;
end;
$$;
create trigger repair_orders_before_write before insert or update on public.repair_orders
  for each row execute function public.repair_orders_before_write();

create table public.repair_status_history (
  id               bigint generated always as identity primary key,
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  repair_order_id  uuid not null references public.repair_orders (id) on delete cascade,
  from_status      text,
  to_status        text not null,
  note             text check (char_length(note) <= 500),
  changed_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now()
);
create index repair_status_history_order_idx on public.repair_status_history (repair_order_id, created_at);
create index repair_status_history_tenant_idx on public.repair_status_history (tenant_id, created_at desc);

create table public.repair_photos (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  repair_order_id  uuid not null references public.repair_orders (id) on delete cascade,
  storage_path     text not null unique check (char_length(storage_path) <= 300),
  kind             text not null default 'intake' check (kind in ('intake', 'diagnosis', 'delivery', 'other')),
  caption          text check (char_length(caption) <= 200),
  size_bytes       integer check (size_bytes > 0),
  uploaded_by      uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now()
);
create index repair_photos_order_idx on public.repair_photos (repair_order_id);

create table public.repair_parts (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants (id) on delete cascade,
  repair_order_id    uuid not null references public.repair_orders (id) on delete cascade,
  product_id         uuid references public.products (id) on delete restrict, -- null = repuesto externo, sin stock
  description        text not null check (char_length(description) between 1 and 160),
  quantity           numeric(12, 2) not null check (quantity > 0),
  unit_cost          numeric(12, 2) not null default 0 check (unit_cost >= 0),
  unit_price         numeric(12, 2) not null default 0 check (unit_price >= 0),
  stock_movement_id  uuid references public.stock_movements (id) on delete set null,
  reverted_at        timestamptz,
  reverted_by        uuid references auth.users (id) on delete set null,
  created_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now()
);
create index repair_parts_order_idx on public.repair_parts (repair_order_id);
create index repair_parts_product_idx on public.repair_parts (tenant_id, product_id);

create table public.warranties (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  repair_order_id  uuid not null unique references public.repair_orders (id) on delete cascade,
  policy_id        uuid references public.warranty_policies (id) on delete set null,
  service_type     text check (char_length(service_type) <= 80),
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,
  conditions       text check (char_length(conditions) <= 4000),
  status           text not null default 'active' check (status in ('active', 'claimed', 'voided')),
  voided_reason    text check (char_length(voided_reason) <= 300),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (ends_at >= starts_at)
);
create index warranties_tenant_ends_idx on public.warranties (tenant_id, ends_at);
create trigger warranties_updated_at before update on public.warranties
  for each row execute function public.set_updated_at();

create table public.warranty_claims (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants (id) on delete cascade,
  warranty_id           uuid not null references public.warranties (id) on delete cascade,
  reported_at           timestamptz not null default now(),
  description           text not null check (char_length(description) between 3 and 2000),
  status                text not null default 'open' check (status in ('open', 'resolved', 'rejected')),
  resolution            text check (char_length(resolution) <= 2000),
  resolved_at           timestamptz,
  new_repair_order_id   uuid references public.repair_orders (id) on delete set null,
  created_by            uuid references auth.users (id) on delete set null,
  created_at            timestamptz not null default now()
);
create index warranty_claims_warranty_idx on public.warranty_claims (warranty_id);

create or replace function public.warranty_claims_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.warranties w where w.id = new.warranty_id and w.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    if exists (select 1 from public.warranties w where w.id = new.warranty_id and (w.status = 'voided' or w.ends_at < now())) then
      raise exception 'warranty_not_active';
    end if;
  end if;
  if new.status <> 'open' and new.resolved_at is null then new.resolved_at := now(); end if;
  return new;
end;
$$;
create trigger warranty_claims_before_write before insert or update on public.warranty_claims
  for each row execute function public.warranty_claims_before_write();

create or replace function public.warranty_claims_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.warranties set status = 'claimed' where id = new.warranty_id and status = 'active';
  return new;
end;
$$;
create trigger warranty_claims_after_insert after insert on public.warranty_claims
  for each row execute function public.warranty_claims_after_insert();

-- ---------------------------------------------------------------------------
-- Funciones transaccionales de reparaciones
-- ---------------------------------------------------------------------------

/**
 * Crea una orden (y el dispositivo, si es nuevo) en una sola transacción.
 * p_device: {brand, model, color, imei, serial_number} cuando p_device_id es null.
 * p_order:  {contact_phone, intake_condition, accessories, reported_issue, service_type,
 *            quoted_price, estimated_delivery_at, technician_id, warranty_policy_id,
 *            notes, customer_accepted}
 */
create or replace function public.create_repair_order(p_tenant uuid, p_customer uuid, p_device_id uuid, p_device jsonb, p_order jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_device uuid := p_device_id;
  v_seq bigint;
  v_prefix text;
  v_order uuid;
  v_policy public.warranty_policies%rowtype;
  v_limit integer;
begin
  perform public.assert_can(p_tenant, 'repairs:write');
  if not exists (select 1 from public.customers where id = p_customer and tenant_id = p_tenant) then
    raise exception 'invalid_reference';
  end if;

  -- Límite mensual de reparaciones del plan
  select (p.limits ->> 'max_repairs_month')::integer into v_limit
  from public.subscriptions s join public.subscription_plans p on p.id = s.plan_id where s.tenant_id = p_tenant;
  if v_limit is not null and (
    select count(*) from public.repair_orders where tenant_id = p_tenant and received_at >= date_trunc('month', now())
  ) >= v_limit then
    raise exception 'plan_limit_repairs';
  end if;

  if v_device is null then
    insert into public.devices (tenant_id, customer_id, brand, model, color, imei, serial_number)
    values (p_tenant, p_customer, trim(p_device ->> 'brand'), trim(p_device ->> 'model'),
            nullif(trim(p_device ->> 'color'), ''), nullif(regexp_replace(coalesce(p_device ->> 'imei', ''), '\D', '', 'g'), ''),
            nullif(trim(p_device ->> 'serial_number'), ''))
    returning id into v_device;
  elsif not exists (select 1 from public.devices where id = v_device and tenant_id = p_tenant and customer_id = p_customer) then
    raise exception 'invalid_reference';
  end if;

  if nullif(p_order ->> 'warranty_policy_id', '') is not null then
    select * into v_policy from public.warranty_policies where id = (p_order ->> 'warranty_policy_id')::uuid and tenant_id = p_tenant;
  else
    select * into v_policy from public.warranty_policies where tenant_id = p_tenant and is_default and is_active;
  end if;

  v_seq := public.next_counter(p_tenant, 'repair_order');
  select order_prefix into v_prefix from public.tenants where id = p_tenant;

  insert into public.repair_orders (
    tenant_id, seq, order_number, customer_id, device_id, contact_phone, intake_condition, accessories, reported_issue,
    service_type, quoted_price, estimated_delivery_at, technician_id, warranty_policy_id, warranty_days, notes,
    customer_accepted_at, created_by
  ) values (
    p_tenant, v_seq, v_prefix || '-' || lpad(v_seq::text, 6, '0'), p_customer, v_device,
    coalesce(nullif(trim(p_order ->> 'contact_phone'), ''), (select phone from public.customers where id = p_customer)),
    nullif(trim(p_order ->> 'intake_condition'), ''), nullif(trim(p_order ->> 'accessories'), ''),
    trim(p_order ->> 'reported_issue'), nullif(trim(p_order ->> 'service_type'), ''),
    nullif(p_order ->> 'quoted_price', '')::numeric, nullif(p_order ->> 'estimated_delivery_at', '')::timestamptz,
    nullif(p_order ->> 'technician_id', '')::uuid, v_policy.id, coalesce(v_policy.days, 0),
    nullif(trim(p_order ->> 'notes'), ''),
    case when (p_order ->> 'customer_accepted')::boolean then now() end, auth.uid()
  ) returning id into v_order;

  insert into public.repair_status_history (tenant_id, repair_order_id, from_status, to_status, note, changed_by)
  values (p_tenant, v_order, null, 'received', 'Equipo recibido', auth.uid());

  return v_order;
end;
$$;

/** Recalcula el costo de materiales de la orden (uso interno). */
create or replace function public.recalc_parts_cost(p_order uuid)
returns void language sql security definer set search_path = '' as $$
  update public.repair_orders set parts_cost = coalesce((
    select sum(round(quantity * unit_cost, 2)) from public.repair_parts where repair_order_id = p_order and reverted_at is null
  ), 0) where id = p_order;
$$;

/**
 * Agrega un repuesto a la orden. Con producto de inventario, descuenta el
 * stock en la misma transacción (falla si no alcanza). Sin producto, es un
 * repuesto externo con su costo informado.
 */
create or replace function public.add_repair_part(
  p_order uuid, p_product uuid, p_quantity numeric, p_unit_price numeric default null,
  p_description text default null, p_unit_cost numeric default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_o public.repair_orders%rowtype;
  v_p public.products%rowtype;
  v_part uuid := gen_random_uuid();
  v_mov uuid;
begin
  select * into v_o from public.repair_orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_o.tenant_id, 'repairs:write');
  if v_o.status in ('delivered', 'canceled') then raise exception 'repair_locked'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'invalid_quantity'; end if;

  if p_product is not null then
    select * into v_p from public.products where id = p_product and tenant_id = v_o.tenant_id;
    if not found then raise exception 'invalid_reference'; end if;
    v_mov := public.apply_stock_movement(p_product, 'repair_use', -p_quantity, null, 'repair_part', v_part,
                                         'Orden ' || v_o.order_number);
    insert into public.repair_parts (id, tenant_id, repair_order_id, product_id, description, quantity, unit_cost, unit_price, stock_movement_id, created_by)
    values (v_part, v_o.tenant_id, p_order, p_product, coalesce(nullif(trim(p_description), ''), v_p.name), p_quantity,
            v_p.avg_cost, coalesce(p_unit_price, v_p.sale_price), v_mov, auth.uid());
  else
    if char_length(trim(coalesce(p_description, ''))) = 0 then raise exception 'description_required'; end if;
    insert into public.repair_parts (id, tenant_id, repair_order_id, description, quantity, unit_cost, unit_price, created_by)
    values (v_part, v_o.tenant_id, p_order, trim(p_description), p_quantity, coalesce(p_unit_cost, 0), coalesce(p_unit_price, 0), auth.uid());
  end if;

  perform public.recalc_parts_cost(p_order);
  return v_part;
end;
$$;

/** Quita un repuesto de la orden y (opcionalmente) devuelve el stock. */
create or replace function public.remove_repair_part(p_part uuid, p_restock boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_part public.repair_parts%rowtype;
  v_o public.repair_orders%rowtype;
begin
  select * into v_part from public.repair_parts where id = p_part for update;
  if not found then raise exception 'not_found'; end if;
  select * into v_o from public.repair_orders where id = v_part.repair_order_id for update;
  perform public.assert_can(v_o.tenant_id, 'repairs:write');
  if v_o.status in ('delivered', 'canceled') then raise exception 'repair_locked'; end if;
  if v_part.reverted_at is not null then raise exception 'already_reverted'; end if;

  if v_part.product_id is not null and p_restock then
    perform public.apply_stock_movement(v_part.product_id, 'repair_return', v_part.quantity, v_part.unit_cost, 'repair_part', v_part.id,
                                        'Devolución orden ' || v_o.order_number);
  end if;
  update public.repair_parts set reverted_at = now(), reverted_by = auth.uid() where id = p_part;
  perform public.recalc_parts_cost(v_o.id);
end;
$$;

/** Transiciones permitidas. Las órdenes entregadas y canceladas son finales. */
create or replace function public.repair_transition_allowed(p_from text, p_to text)
returns boolean language sql immutable set search_path = '' as $$
  select p_from <> p_to
     and p_from not in ('delivered', 'canceled')
     and p_to not in ('received', 'canceled')
     and (p_to <> 'delivered' or p_from = 'ready');
$$;

/**
 * Cambia el estado de una orden con historial.
 *   * 'quote_sent' / 'awaiting_approval' exigen un presupuesto.
 *   * Salir de 'quote_sent'/'awaiting_approval' hacia trabajo marca el presupuesto como aprobado.
 *   * 'delivered' exige importe final y saldo cero, salvo autorización explícita
 *     de alguien con 'repairs:deliver_with_debt' (queda registrada). Crea la garantía.
 *   * Para cancelar se usa cancel_repair_order().
 */
create or replace function public.change_repair_status(p_order uuid, p_status text, p_note text default null, p_allow_debt boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_o public.repair_orders%rowtype;
  v_balance numeric;
  v_policy public.warranty_policies%rowtype;
begin
  select * into v_o from public.repair_orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_o.tenant_id, 'repairs:write');
  if p_status = 'canceled' then raise exception 'use_cancel'; end if;
  if not public.repair_transition_allowed(v_o.status, p_status) then raise exception 'invalid_transition'; end if;

  if p_status in ('quote_sent', 'awaiting_approval') and v_o.quoted_price is null then
    raise exception 'quote_required';
  end if;

  if p_status = 'delivered' then
    if v_o.final_price is null then raise exception 'final_price_required'; end if;
    v_balance := v_o.final_price - v_o.amount_paid;
    if v_balance > 0 then
      if not p_allow_debt then raise exception 'delivery_requires_payment'; end if;
      if not public.has_permission(v_o.tenant_id, 'repairs:deliver_with_debt') then raise exception 'debt_not_authorized'; end if;
    end if;
    update public.repair_orders set status = 'delivered', delivered_at = now(),
      delivered_with_debt_by = case when v_balance > 0 then auth.uid() end
    where id = p_order;

    if v_o.warranty_days > 0 then
      select * into v_policy from public.warranty_policies where id = v_o.warranty_policy_id;
      insert into public.warranties (tenant_id, repair_order_id, policy_id, service_type, starts_at, ends_at, conditions)
      values (v_o.tenant_id, p_order, v_policy.id, coalesce(v_o.service_type, v_policy.service_type), now(),
              now() + make_interval(days => v_o.warranty_days), v_policy.conditions)
      on conflict (repair_order_id) do nothing;
    end if;
  else
    update public.repair_orders set status = p_status,
      quote_approved_at = case
        when v_o.status in ('quote_sent', 'awaiting_approval') and p_status in ('awaiting_parts', 'repairing', 'testing', 'ready')
        then coalesce(quote_approved_at, now()) else quote_approved_at end
    where id = p_order;
  end if;

  insert into public.repair_status_history (tenant_id, repair_order_id, from_status, to_status, note, changed_by)
  values (v_o.tenant_id, p_order, v_o.status, p_status,
          coalesce(left(nullif(trim(p_note), ''), 500), case when p_status = 'delivered' and v_balance > 0 then 'Entregado con saldo pendiente autorizado' end),
          auth.uid());
end;
$$;

/** Cancela la orden. Con p_restock devuelve al inventario los repuestos usados. */
create or replace function public.cancel_repair_order(p_order uuid, p_reason text, p_restock boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_o public.repair_orders%rowtype;
  v_part public.repair_parts%rowtype;
begin
  select * into v_o from public.repair_orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_o.tenant_id, 'repairs:write');
  if v_o.status in ('delivered', 'canceled') then raise exception 'invalid_transition'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;

  for v_part in select * from public.repair_parts where repair_order_id = p_order and reverted_at is null for update loop
    if p_restock and v_part.product_id is not null then
      perform public.apply_stock_movement(v_part.product_id, 'repair_return', v_part.quantity, v_part.unit_cost, 'repair_part', v_part.id,
                                          'Cancelación orden ' || v_o.order_number);
      update public.repair_parts set reverted_at = now(), reverted_by = auth.uid() where id = v_part.id;
    end if;
  end loop;
  perform public.recalc_parts_cost(p_order);

  update public.repair_orders set status = 'canceled', canceled_reason = left(trim(p_reason), 500) where id = p_order;
  insert into public.repair_status_history (tenant_id, repair_order_id, from_status, to_status, note, changed_by)
  values (v_o.tenant_id, p_order, v_o.status, 'canceled', left(trim(p_reason), 500), auth.uid());
end;
$$;

/**
 * Eliminación controlada: solo órdenes sin pagos ni repuestos de inventario
 * activos, con permiso 'repairs:delete' y motivo. Queda en la auditoría con
 * la copia completa de la orden.
 */
create or replace function public.delete_repair_order(p_order uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_o public.repair_orders%rowtype;
begin
  select * into v_o from public.repair_orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_o.tenant_id, 'repairs:delete');
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  if v_o.amount_paid > 0 then raise exception 'repair_has_payments'; end if;
  if exists (select 1 from public.repair_parts where repair_order_id = p_order and product_id is not null and reverted_at is null) then
    raise exception 'repair_has_parts';
  end if;
  insert into public.audit_logs (tenant_id, actor_id, action, entity, entity_id, old_data, metadata)
  values (v_o.tenant_id, auth.uid(), 'delete', 'repair_orders', p_order::text, to_jsonb(v_o), jsonb_build_object('reason', left(p_reason, 300)));
  delete from public.repair_orders where id = p_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- Datos por defecto de cada negocio nuevo
-- ---------------------------------------------------------------------------
create or replace function public.seed_operations_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.categories (tenant_id, name, sort_order)
  select new.id, n, o from unnest(array['Pantallas', 'Baterías', 'Módulos', 'Flex', 'Conectores', 'Cámaras', 'Parlantes',
                                        'Micrófonos', 'Herramientas', 'Accesorios', 'Otros']) with ordinality as t(n, o);
  insert into public.warranty_policies (tenant_id, name, days, conditions, is_default)
  values (new.id, 'Garantía estándar', 30,
          'Cubre únicamente la reparación realizada y los repuestos colocados. No cubre golpes, humedad, pantallas o equipos dañados por mal uso, ni intervenciones de terceros. Revisá y adaptá estas condiciones a tu negocio y a la normativa vigente.',
          true);
  return new;
end;
$$;
create trigger tenants_seed_operations after insert on public.tenants
  for each row execute function public.seed_operations_defaults();

-- ---------------------------------------------------------------------------
-- Auditoría
-- ---------------------------------------------------------------------------
create trigger customers_audit after insert or update or delete on public.customers for each row execute function public.audit_row();
create trigger devices_audit after update or delete on public.devices for each row execute function public.audit_row();
create trigger repair_orders_audit after insert or update on public.repair_orders for each row execute function public.audit_row();
create trigger repair_parts_audit after insert or update on public.repair_parts for each row execute function public.audit_row();
create trigger products_audit after insert or update or delete on public.products for each row execute function public.audit_row();
create trigger warranty_policies_audit after insert or update or delete on public.warranty_policies for each row execute function public.audit_row();
create trigger warranties_audit after insert or update on public.warranties for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.customers enable row level security;
alter table public.devices enable row level security;
alter table public.categories enable row level security;
alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.stock_movements enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.warranty_policies enable row level security;
alter table public.repair_orders enable row level security;
alter table public.repair_status_history enable row level security;
alter table public.repair_photos enable row level security;
alter table public.repair_parts enable row level security;
alter table public.warranties enable row level security;
alter table public.warranty_claims enable row level security;

-- Clientes: leer con customers:read; quien gestiona reparaciones también los ve (para elegir el cliente).
create policy customers_select on public.customers for select to authenticated
  using (tenant_id in (select public.my_tenants('customers:read')));
create policy customers_insert on public.customers for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('customers:write')));
create policy customers_update on public.customers for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('customers:write')))
  with check (tenant_id in (select public.my_writable_tenants('customers:write')));
create policy customers_delete on public.customers for delete to authenticated
  using (tenant_id in (select public.my_writable_tenants('customers:delete')));

create policy devices_select on public.devices for select to authenticated
  using (tenant_id in (select public.my_tenants('repairs:read')) or tenant_id in (select public.my_tenants('customers:read')));
create policy devices_insert on public.devices for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('repairs:write')));
create policy devices_update on public.devices for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('repairs:write')))
  with check (tenant_id in (select public.my_writable_tenants('repairs:write')));

create policy categories_select on public.categories for select to authenticated
  using (tenant_id in (select public.my_tenants('inventory:read')));
create policy categories_write on public.categories for all to authenticated
  using (tenant_id in (select public.my_writable_tenants('inventory:write')))
  with check (tenant_id in (select public.my_writable_tenants('inventory:write')));

create policy suppliers_select on public.suppliers for select to authenticated
  using (tenant_id in (select public.my_tenants('inventory:read')));
create policy suppliers_write on public.suppliers for all to authenticated
  using (tenant_id in (select public.my_writable_tenants('inventory:write')))
  with check (tenant_id in (select public.my_writable_tenants('inventory:write')));

create policy products_select on public.products for select to authenticated
  using (tenant_id in (select public.my_tenants('inventory:read')));
create policy products_insert on public.products for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('inventory:write')));
create policy products_update on public.products for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('inventory:write')))
  with check (tenant_id in (select public.my_writable_tenants('inventory:write')));

create policy stock_movements_select on public.stock_movements for select to authenticated
  using (tenant_id in (select public.my_tenants('inventory:read')));

create policy purchases_select on public.purchases for select to authenticated
  using (tenant_id in (select public.my_tenants('inventory:read')));
create policy purchase_items_select on public.purchase_items for select to authenticated
  using (tenant_id in (select public.my_tenants('inventory:read')));

create policy warranty_policies_select on public.warranty_policies for select to authenticated
  using (tenant_id in (select public.my_tenants('warranties:read')) or tenant_id in (select public.my_tenants('repairs:read')));
create policy warranty_policies_write on public.warranty_policies for all to authenticated
  using (tenant_id in (select public.my_writable_tenants('settings:manage')))
  with check (tenant_id in (select public.my_writable_tenants('settings:manage')));

create policy repair_orders_select on public.repair_orders for select to authenticated
  using (tenant_id in (select public.my_tenants('repairs:read')));
create policy repair_orders_update on public.repair_orders for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('repairs:write')))
  with check (tenant_id in (select public.my_writable_tenants('repairs:write')));

create policy repair_status_history_select on public.repair_status_history for select to authenticated
  using (tenant_id in (select public.my_tenants('repairs:read')));

create policy repair_photos_select on public.repair_photos for select to authenticated
  using (tenant_id in (select public.my_tenants('repairs:read')));
create policy repair_photos_insert on public.repair_photos for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('repairs:write'))
              and exists (select 1 from public.repair_orders o where o.id = repair_order_id and o.tenant_id = repair_photos.tenant_id));
create policy repair_photos_delete on public.repair_photos for delete to authenticated
  using (tenant_id in (select public.my_writable_tenants('repairs:write')));

create policy repair_parts_select on public.repair_parts for select to authenticated
  using (tenant_id in (select public.my_tenants('repairs:read')));

create policy warranties_select on public.warranties for select to authenticated
  using (tenant_id in (select public.my_tenants('warranties:read')));
create policy warranties_update on public.warranties for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('warranties:write')))
  with check (tenant_id in (select public.my_writable_tenants('warranties:write')));

create policy warranty_claims_select on public.warranty_claims for select to authenticated
  using (tenant_id in (select public.my_tenants('warranties:read')));
create policy warranty_claims_insert on public.warranty_claims for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('warranties:write')));
create policy warranty_claims_update on public.warranty_claims for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('warranties:write')))
  with check (tenant_id in (select public.my_writable_tenants('warranties:write')));

-- ---------------------------------------------------------------------------
-- Privilegios
-- ---------------------------------------------------------------------------
revoke all on table public.customers, public.devices, public.categories, public.suppliers, public.products,
  public.stock_movements, public.purchases, public.purchase_items, public.warranty_policies, public.repair_orders,
  public.repair_status_history, public.repair_photos, public.repair_parts, public.warranties, public.warranty_claims
from anon, authenticated;

grant select, delete on public.customers to authenticated;
grant insert (tenant_id, full_name, phone, email, document_id, notes, tags, segment, contact_preference, marketing_consent, referred_by)
  on public.customers to authenticated;
grant update (full_name, phone, email, document_id, notes, tags, segment, contact_preference, marketing_consent, referred_by, archived_at)
  on public.customers to authenticated;

grant select on public.devices to authenticated;
grant insert (tenant_id, customer_id, brand, model, color, imei, serial_number, notes) on public.devices to authenticated;
grant update (brand, model, color, imei, serial_number, notes) on public.devices to authenticated;

grant select, insert, update, delete on public.categories, public.suppliers to authenticated;

grant select on public.products to authenticated;
grant insert (tenant_id, sku, name, category_id, compatible_brand, compatible_model, supplier_id, purchase_price, sale_price, stock, min_stock, location, is_active)
  on public.products to authenticated;
grant update (sku, name, category_id, compatible_brand, compatible_model, supplier_id, sale_price, min_stock, location, is_active)
  on public.products to authenticated;

grant select on public.stock_movements, public.purchases, public.purchase_items to authenticated;
grant select, insert, update, delete on public.warranty_policies to authenticated;

grant select on public.repair_orders to authenticated;
grant update (contact_phone, intake_condition, accessories, reported_issue, diagnosis, work_performed, service_type, labor_cost,
              quoted_price, final_price, technician_id, estimated_delivery_at, warranty_policy_id, warranty_days, notes, customer_accepted_at)
  on public.repair_orders to authenticated;

grant select on public.repair_status_history, public.repair_parts to authenticated;
grant select, delete on public.repair_photos to authenticated;
grant insert (tenant_id, repair_order_id, storage_path, kind, caption, size_bytes) on public.repair_photos to authenticated;

grant select on public.warranties to authenticated;
grant update (status, voided_reason, conditions) on public.warranties to authenticated;
grant select on public.warranty_claims to authenticated;
grant insert (tenant_id, warranty_id, reported_at, description) on public.warranty_claims to authenticated;
grant update (status, resolution, new_repair_order_id) on public.warranty_claims to authenticated;

revoke all on function
  public.normalize_phone(text), public.search_text(text), public.customers_before_write(),
  public.find_customer_duplicates(uuid, text, text, text, uuid), public.devices_before_write(), public.products_before_write(),
  public.apply_stock_movement(uuid, text, numeric, numeric, text, uuid, text), public.products_initial_stock(),
  public.adjust_stock(uuid, numeric, text, numeric), public.repair_total(public.repair_orders), public.repair_orders_before_write(),
  public.warranty_claims_before_write(), public.warranty_claims_after_insert(),
  public.create_repair_order(uuid, uuid, uuid, jsonb, jsonb), public.recalc_parts_cost(uuid),
  public.add_repair_part(uuid, uuid, numeric, numeric, text, numeric), public.remove_repair_part(uuid, boolean),
  public.repair_transition_allowed(text, text), public.change_repair_status(uuid, text, text, boolean),
  public.cancel_repair_order(uuid, text, boolean), public.delete_repair_order(uuid, text), public.seed_operations_defaults()
from public, anon, authenticated;

grant execute on function
  public.normalize_phone(text), public.search_text(text), public.find_customer_duplicates(uuid, text, text, text, uuid),
  public.adjust_stock(uuid, numeric, text, numeric), public.repair_total(public.repair_orders),
  public.create_repair_order(uuid, uuid, uuid, jsonb, jsonb), public.add_repair_part(uuid, uuid, numeric, numeric, text, numeric),
  public.remove_repair_part(uuid, boolean), public.repair_transition_allowed(text, text),
  public.change_repair_status(uuid, text, text, boolean), public.cancel_repair_order(uuid, text, boolean),
  public.delete_repair_order(uuid, text)
to authenticated;
