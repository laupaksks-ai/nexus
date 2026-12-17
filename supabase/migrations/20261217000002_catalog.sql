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
