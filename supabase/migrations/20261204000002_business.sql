-- =============================================================================
-- NEXUS — Business data: categories, customers, products, inventory, sales,
-- financial transactions. All tables are tenant-scoped by org_id and use
-- composite foreign keys (org_id, id) so a row can never reference another
-- organization's data, even if a client forges IDs.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Categories
-- ---------------------------------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  kind        text not null check (kind in ('income', 'expense', 'product')),
  color       text check (color ~ '^#[0-9a-fA-F]{6}$'),
  is_system   boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (org_id, id)
);
create unique index categories_unique_name on public.categories (org_id, kind, lower(name));

-- ---------------------------------------------------------------------------
-- Customers (CRM)
-- ---------------------------------------------------------------------------
create table public.customers (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  email       text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone       text check (char_length(phone) <= 40),
  company     text check (char_length(company) <= 120),
  tax_id      text check (char_length(tax_id) <= 20),
  address     text check (char_length(address) <= 200),
  tags        text[] not null default '{}',
  status      text not null default 'active' check (status in ('active', 'archived')),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, id)
);
create index customers_org_idx on public.customers (org_id, created_at desc);
create index customers_name_idx on public.customers (org_id, lower(name));
create trigger customers_updated_at before update on public.customers
  for each row execute function public.set_updated_at();

create table public.customer_notes (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  customer_id  uuid not null,
  author_id    uuid references auth.users (id) on delete set null default auth.uid(),
  body         text not null check (char_length(body) between 1 and 4000),
  created_at   timestamptz not null default now(),
  foreign key (org_id, customer_id) references public.customers (org_id, id) on delete cascade
);
create index customer_notes_idx on public.customer_notes (org_id, customer_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Products
-- ---------------------------------------------------------------------------
create table public.products (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  sku          text check (char_length(sku) <= 40),
  name         text not null check (char_length(name) between 1 and 120),
  description  text check (char_length(description) <= 1000),
  category_id  uuid,
  unit         text not null default 'unidad' check (char_length(unit) <= 20),
  unit_cost    numeric(14,2) not null default 0 check (unit_cost >= 0),
  sale_price   numeric(14,2) not null default 0 check (sale_price >= 0),
  stock        numeric(14,3) not null default 0 check (stock >= 0),
  min_stock    numeric(14,3) not null default 0 check (min_stock >= 0),
  active       boolean not null default true,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, category_id) references public.categories (org_id, id) on delete set null (category_id)
);
create unique index products_sku_unique on public.products (org_id, lower(sku)) where sku is not null;
create index products_org_idx on public.products (org_id, name);
create trigger products_updated_at before update on public.products
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Sales
-- ---------------------------------------------------------------------------
create table public.sales (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  number          bigint generated always as identity,
  customer_id     uuid,
  sale_date       date not null default current_date,
  status          text not null default 'completed' check (status in ('completed', 'voided')),
  subtotal        numeric(14,2) not null default 0 check (subtotal >= 0),
  discount        numeric(14,2) not null default 0 check (discount >= 0),
  total           numeric(14,2) not null default 0 check (total >= 0),
  cost_total      numeric(14,2) not null default 0 check (cost_total >= 0),
  payment_method  text check (payment_method in ('cash', 'debit', 'credit', 'transfer', 'mercadopago', 'other')),
  notes           text check (char_length(notes) <= 1000),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  voided_at       timestamptz,
  voided_by       uuid references auth.users (id) on delete set null,
  unique (org_id, id),
  foreign key (org_id, customer_id) references public.customers (org_id, id) on delete set null (customer_id)
);
create index sales_org_date_idx on public.sales (org_id, sale_date desc);
create index sales_customer_idx on public.sales (org_id, customer_id, sale_date desc);

create table public.sale_items (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  sale_id     uuid not null,
  product_id  uuid,
  description text not null,
  quantity    numeric(14,3) not null check (quantity > 0),
  unit_price  numeric(14,2) not null check (unit_price >= 0),
  unit_cost   numeric(14,2) not null default 0 check (unit_cost >= 0),
  line_total  numeric(14,2) generated always as (round(quantity * unit_price, 2)) stored,
  foreign key (org_id, sale_id) references public.sales (org_id, id) on delete cascade,
  foreign key (org_id, product_id) references public.products (org_id, id) on delete set null (product_id)
);
create index sale_items_sale_idx on public.sale_items (org_id, sale_id);
create index sale_items_product_idx on public.sale_items (org_id, product_id);

-- ---------------------------------------------------------------------------
-- Inventory movements (append-only ledger; drives products.stock)
-- ---------------------------------------------------------------------------
create table public.inventory_movements (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  product_id  uuid not null,
  type        text not null check (type in ('initial', 'purchase', 'sale', 'sale_void', 'adjustment_in', 'adjustment_out', 'return')),
  quantity    numeric(14,3) not null check (quantity > 0),
  unit_cost   numeric(14,2) check (unit_cost >= 0),
  reason      text check (char_length(reason) <= 300),
  sale_id     uuid,
  created_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  foreign key (org_id, product_id) references public.products (org_id, id) on delete cascade,
  foreign key (org_id, sale_id) references public.sales (org_id, id) on delete set null (sale_id)
);
create index inventory_movements_idx on public.inventory_movements (org_id, product_id, created_at desc);
create index inventory_movements_org_idx on public.inventory_movements (org_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Financial transactions
-- ---------------------------------------------------------------------------
create table public.transactions (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  type            text not null check (type in ('income', 'expense')),
  amount          numeric(14,2) not null check (amount > 0),
  occurred_on     date not null default current_date,
  category_id     uuid,
  description     text check (char_length(description) <= 300),
  payment_method  text check (payment_method in ('cash', 'debit', 'credit', 'transfer', 'mercadopago', 'other')),
  customer_id     uuid,
  sale_id         uuid,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (org_id, category_id) references public.categories (org_id, id) on delete set null (category_id),
  foreign key (org_id, customer_id) references public.customers (org_id, id) on delete set null (customer_id),
  foreign key (org_id, sale_id) references public.sales (org_id, id) on delete cascade
);
create index transactions_org_date_idx on public.transactions (org_id, occurred_on desc);
create index transactions_category_idx on public.transactions (org_id, category_id);
create unique index transactions_sale_unique on public.transactions (sale_id) where sale_id is not null;
create trigger transactions_updated_at before update on public.transactions
  for each row execute function public.set_updated_at();

-- =============================================================================
-- Integrity triggers
-- =============================================================================

-- Stock can only change through inventory_movements.
create or replace function public.guard_product_stock()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.stock is distinct from old.stock
     and coalesce(current_setting('nexus.stock_sync', true), '') <> 'on' then
    raise exception 'stock_direct_update' using errcode = 'P0001',
      hint = 'El stock solo se modifica registrando movimientos de inventario.';
  end if;
  return new;
end;
$$;
create trigger products_guard_stock before update on public.products
  for each row execute function public.guard_product_stock();

-- Initial stock on product creation is recorded in the ledger.
create or replace function public.product_initial_movement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.stock > 0 then
    insert into public.inventory_movements (org_id, product_id, type, quantity, unit_cost, reason, created_by)
    values (new.org_id, new.id, 'initial', new.stock, new.unit_cost, 'Stock inicial', auth.uid());
  end if;
  return new;
end;
$$;
create trigger products_initial_movement after insert on public.products
  for each row execute function public.product_initial_movement();

-- Apply a movement to the product stock (atomic; prevents negative stock).
create or replace function public.apply_inventory_movement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delta numeric;
  v_stock numeric;
begin
  if new.type = 'initial' then
    return new; -- already reflected in products.stock at insert time
  end if;

  v_delta := case when new.type in ('purchase', 'sale_void', 'adjustment_in', 'return')
                  then new.quantity else -new.quantity end;

  select stock into v_stock from public.products
    where id = new.product_id and org_id = new.org_id for update;
  if v_stock + v_delta < 0 then
    raise exception 'insufficient_stock' using errcode = 'P0001',
      hint = 'Stock insuficiente para registrar la salida.';
  end if;

  perform set_config('nexus.stock_sync', 'on', true);
  update public.products
    set stock = stock + v_delta,
        unit_cost = case when new.type = 'purchase' and new.unit_cost is not null then new.unit_cost else unit_cost end
    where id = new.product_id and org_id = new.org_id;
  perform set_config('nexus.stock_sync', 'off', true);
  return new;
end;
$$;
create trigger inventory_movements_apply after insert on public.inventory_movements
  for each row execute function public.apply_inventory_movement();

-- Transactions generated by a sale can only be changed by voiding the sale.
create or replace function public.guard_sale_transactions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- organization deletion cascades: allow
  if tg_op = 'DELETE' and not exists (select 1 from public.organizations where id = old.org_id) then
    return old;
  end if;
  if old.sale_id is not null and coalesce(current_setting('nexus.sale_sync', true), '') <> 'on' then
    raise exception 'transaction_linked_to_sale' using errcode = 'P0001',
      hint = 'Este ingreso proviene de una venta. Anulá la venta para modificarlo.';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger transactions_guard_sale before update or delete on public.transactions
  for each row execute function public.guard_sale_transactions();

-- Plan record limit (customers + products + sales + transactions).
create or replace function public.enforce_record_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := public.org_limit(new.org_id, 'records');
  v_count bigint;
begin
  if v_limit is null then
    return new;
  end if;
  select
    (select count(*) from public.customers where org_id = new.org_id) +
    (select count(*) from public.products where org_id = new.org_id) +
    (select count(*) from public.sales where org_id = new.org_id) +
    (select count(*) from public.transactions where org_id = new.org_id and sale_id is null)
  into v_count;
  if v_count >= v_limit then
    raise exception 'plan_limit_records' using errcode = 'P0001',
      hint = 'Alcanzaste el límite de registros de tu plan.';
  end if;
  return new;
end;
$$;
create trigger customers_record_limit before insert on public.customers
  for each row execute function public.enforce_record_limit();
create trigger products_record_limit before insert on public.products
  for each row execute function public.enforce_record_limit();
create trigger sales_record_limit before insert on public.sales
  for each row execute function public.enforce_record_limit();
create trigger transactions_record_limit before insert on public.transactions
  for each row when (new.sale_id is null) execute function public.enforce_record_limit();

-- =============================================================================
-- RPC: create a sale atomically
--   * validates membership
--   * locks products, snapshots price & cost
--   * creates sale + items + stock movements + income transaction
-- SECURITY DEFINER with explicit membership checks: employees may register
-- sales without holding UPDATE rights on sales/products. Every lookup is
-- filtered by p_org and composite FKs reject foreign-tenant references.
-- =============================================================================
create or replace function public.create_sale(
  p_org            uuid,
  p_items          jsonb,
  p_customer_id    uuid default null,
  p_sale_date      date default current_date,
  p_discount       numeric default 0,
  p_payment_method text default null,
  p_notes          text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale      uuid;
  v_item      jsonb;
  v_product   public.products;
  v_qty       numeric;
  v_price     numeric;
  v_subtotal  numeric := 0;
  v_cost      numeric := 0;
  v_total     numeric;
  v_category  uuid;
  v_customer_name text;
begin
  if not public.is_org_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'sale_without_items' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'sale_too_many_items' using errcode = 'P0001';
  end if;
  if coalesce(p_discount, 0) < 0 then
    raise exception 'invalid_discount' using errcode = 'P0001';
  end if;

  insert into public.sales (org_id, customer_id, sale_date, discount, payment_method, notes, created_by)
  values (p_org, p_customer_id, coalesce(p_sale_date, current_date), coalesce(p_discount, 0), p_payment_method, p_notes, auth.uid())
  returning id into v_sale;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'invalid_quantity' using errcode = 'P0001';
    end if;

    select * into v_product from public.products
      where id = (v_item ->> 'product_id')::uuid and org_id = p_org and active
      for update;
    if not found then
      raise exception 'product_not_found' using errcode = 'P0001';
    end if;

    v_price := coalesce((v_item ->> 'unit_price')::numeric, v_product.sale_price);
    if v_price < 0 then
      raise exception 'invalid_price' using errcode = 'P0001';
    end if;

    insert into public.sale_items (org_id, sale_id, product_id, description, quantity, unit_price, unit_cost)
    values (p_org, v_sale, v_product.id, v_product.name, v_qty, v_price, v_product.unit_cost);

    insert into public.inventory_movements (org_id, product_id, type, quantity, unit_cost, sale_id, reason)
    values (p_org, v_product.id, 'sale', v_qty, v_product.unit_cost, v_sale, 'Venta');

    v_subtotal := v_subtotal + round(v_qty * v_price, 2);
    v_cost := v_cost + round(v_qty * v_product.unit_cost, 2);
  end loop;

  v_total := greatest(v_subtotal - coalesce(p_discount, 0), 0);

  update public.sales set subtotal = v_subtotal, total = v_total, cost_total = v_cost
    where id = v_sale;

  if v_total > 0 then
    select id into v_category from public.categories
      where org_id = p_org and kind = 'income' and is_system and name = 'Ventas' limit 1;
    if p_customer_id is not null then
      select name into v_customer_name from public.customers where id = p_customer_id and org_id = p_org;
    end if;
    insert into public.transactions (org_id, type, amount, occurred_on, category_id, description, payment_method, customer_id, sale_id, created_by)
    values (p_org, 'income', v_total, coalesce(p_sale_date, current_date), v_category,
            'Venta #' || (select number from public.sales where id = v_sale)
              || coalesce(' — ' || v_customer_name, ''),
            p_payment_method, p_customer_id, v_sale, auth.uid());
  end if;

  return v_sale;
end;
$$;

-- RPC: void a sale (admin/owner). Returns stock and removes the income.
create or replace function public.void_sale(p_sale uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_item public.sale_items;
begin
  select * into v_sale from public.sales where id = p_sale for update;
  if not found then
    raise exception 'sale_not_found' using errcode = 'P0001';
  end if;
  if not public.has_org_role(v_sale.org_id, array['owner', 'admin']::public.org_role[]) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_sale.status = 'voided' then
    raise exception 'sale_already_voided' using errcode = 'P0001';
  end if;

  for v_item in select * from public.sale_items where sale_id = p_sale and product_id is not null loop
    insert into public.inventory_movements (org_id, product_id, type, quantity, unit_cost, sale_id, reason)
    values (v_sale.org_id, v_item.product_id, 'sale_void', v_item.quantity, v_item.unit_cost, p_sale,
            coalesce('Anulación: ' || p_reason, 'Anulación de venta'));
  end loop;

  perform set_config('nexus.sale_sync', 'on', true);
  delete from public.transactions where sale_id = p_sale and org_id = v_sale.org_id;
  perform set_config('nexus.sale_sync', 'off', true);

  update public.sales set status = 'voided', voided_at = now(), voided_by = auth.uid(),
    notes = case when p_reason is null then notes else concat_ws(E'\n', notes, 'Anulada: ' || p_reason) end
    where id = p_sale;
end;
$$;
