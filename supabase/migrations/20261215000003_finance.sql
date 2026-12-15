-- =============================================================================
-- NEXUS REPAIR 2.0 — 0003 Finanzas
-- Métodos de pago, cajas, pagos (parciales), egresos, ventas de mostrador,
-- compras a proveedores y el libro unificado financial_transactions (vista).
--
-- Conceptos (ver docs/ARQUITECTURA.md §4)
--   * Cobrado: pagos no anulados. Un pago parcial NO es facturación nueva:
--     la orden factura una sola vez (su importe final, al entregarse).
--   * repair_orders.amount_paid se mantiene por trigger y no es editable.
--   * Ningún pago ni egreso se borra: se anula con motivo.
-- =============================================================================

create table public.payment_methods (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  kind        text not null check (kind in ('cash', 'transfer', 'mercadopago', 'card', 'other')),
  name        text not null check (char_length(name) between 2 and 40),
  is_active   boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  unique (tenant_id, name)
);

-- ---------------------------------------------------------------------------
-- Cajas (una abierta por negocio)
-- ---------------------------------------------------------------------------
create table public.cash_registers (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  opened_at        timestamptz not null default now(),
  opened_by        uuid references auth.users (id) on delete set null,
  opening_amount   numeric(12, 2) not null default 0 check (opening_amount >= 0),
  closed_at        timestamptz,
  closed_by        uuid references auth.users (id) on delete set null,
  expected_amount  numeric(12, 2),
  counted_amount   numeric(12, 2) check (counted_amount >= 0),
  difference       numeric(12, 2),
  notes            text check (char_length(notes) <= 1000)
);
create unique index cash_registers_one_open on public.cash_registers (tenant_id) where closed_at is null;
create index cash_registers_tenant_idx on public.cash_registers (tenant_id, opened_at desc);

-- ---------------------------------------------------------------------------
-- Ventas de mostrador
-- ---------------------------------------------------------------------------
create table public.sales (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id) on delete cascade,
  number       text not null,
  customer_id  uuid references public.customers (id) on delete set null,
  sold_at      timestamptz not null default now(),
  total        numeric(12, 2) not null check (total >= 0),
  cost_total   numeric(12, 2) not null default 0 check (cost_total >= 0),
  status       text not null default 'completed' check (status in ('completed', 'voided')),
  voided_at    timestamptz,
  void_reason  text check (char_length(void_reason) <= 300),
  notes        text check (char_length(notes) <= 1000),
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (tenant_id, number)
);
create index sales_tenant_idx on public.sales (tenant_id, sold_at desc);

create table public.sale_items (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id) on delete cascade,
  sale_id      uuid not null references public.sales (id) on delete cascade,
  product_id   uuid references public.products (id) on delete restrict,
  description  text not null check (char_length(description) between 1 and 160),
  quantity     numeric(12, 2) not null check (quantity > 0),
  unit_price   numeric(12, 2) not null check (unit_price >= 0),
  unit_cost    numeric(12, 2) not null default 0 check (unit_cost >= 0)
);
create index sale_items_sale_idx on public.sale_items (sale_id);

-- ---------------------------------------------------------------------------
-- Pagos recibidos (dinero que entra)
-- ---------------------------------------------------------------------------
create table public.payments (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants (id) on delete cascade,
  repair_order_id   uuid references public.repair_orders (id) on delete restrict,
  sale_id           uuid references public.sales (id) on delete restrict,
  customer_id       uuid references public.customers (id) on delete set null,
  amount            numeric(12, 2) not null check (amount > 0),
  method_id         uuid not null references public.payment_methods (id),
  paid_at           timestamptz not null default now(),
  cash_register_id  uuid references public.cash_registers (id) on delete set null,
  reference         text check (char_length(reference) <= 80),
  notes             text check (char_length(notes) <= 500),
  idempotency_key   text check (char_length(idempotency_key) <= 80),
  voided_at         timestamptz,
  voided_by         uuid references auth.users (id) on delete set null,
  void_reason       text check (char_length(void_reason) <= 300),
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  check (num_nonnulls(repair_order_id, sale_id) <= 1)
);
create index payments_tenant_idx on public.payments (tenant_id, paid_at desc);
create index payments_order_idx on public.payments (repair_order_id) where repair_order_id is not null;
create index payments_customer_idx on public.payments (tenant_id, customer_id);
create unique index payments_idempotency on public.payments (tenant_id, idempotency_key) where idempotency_key is not null;

-- ---------------------------------------------------------------------------
-- Egresos (dinero que sale). scope = personal no afecta la ganancia del negocio.
-- ---------------------------------------------------------------------------
create table public.expenses (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants (id) on delete cascade,
  category          text not null check (category in ('parts_purchase', 'rent', 'utilities', 'salaries', 'taxes', 'tools',
                                                       'marketing', 'software', 'transport', 'withdrawal', 'other')),
  scope             text not null default 'business' check (scope in ('business', 'personal')),
  description       text not null check (char_length(description) between 2 and 200),
  amount            numeric(12, 2) not null check (amount > 0),
  spent_at          timestamptz not null default now(),
  method_id         uuid not null references public.payment_methods (id),
  cash_register_id  uuid references public.cash_registers (id) on delete set null,
  supplier_id       uuid references public.suppliers (id) on delete set null,
  purchase_id       uuid references public.purchases (id) on delete set null,
  voided_at         timestamptz,
  voided_by         uuid references auth.users (id) on delete set null,
  void_reason       text check (char_length(void_reason) <= 300),
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now()
);
create index expenses_tenant_idx on public.expenses (tenant_id, spent_at desc);

/** Valida referencias del mismo tenant, asocia la caja abierta si el medio es efectivo. */
create or replace function public.expenses_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.tenant_id <> old.tenant_id then raise exception 'tenant_immutable'; end if;
    if old.voided_at is not null then raise exception 'record_voided'; end if;
    if new.voided_at is not null then
      new.voided_by := auth.uid();
      if char_length(trim(coalesce(new.void_reason, ''))) < 3 then raise exception 'reason_required'; end if;
    end if;
    return new;
  end if;
  if not exists (select 1 from public.payment_methods m where m.id = new.method_id and m.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if new.supplier_id is not null and not exists (select 1 from public.suppliers s where s.id = new.supplier_id and s.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  new.created_by := coalesce(new.created_by, auth.uid());
  new.voided_at := null;
  if (select kind from public.payment_methods where id = new.method_id) = 'cash' then
    new.cash_register_id := (select id from public.cash_registers where tenant_id = new.tenant_id and closed_at is null);
  else
    new.cash_register_id := null;
  end if;
  return new;
end;
$$;
create trigger expenses_before_write before insert or update on public.expenses
  for each row execute function public.expenses_before_write();

-- ---------------------------------------------------------------------------
-- Saldo pagado de la orden (derivado, no editable)
-- ---------------------------------------------------------------------------
create or replace function public.sync_repair_amount_paid()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_order uuid := coalesce(new.repair_order_id, old.repair_order_id);
begin
  if v_order is not null then
    update public.repair_orders set amount_paid = coalesce((
      select sum(amount) from public.payments where repair_order_id = v_order and voided_at is null
    ), 0) where id = v_order;
  end if;
  return null;
end;
$$;
create trigger payments_sync_amount_paid after insert or update of voided_at on public.payments
  for each row execute function public.sync_repair_amount_paid();

-- ---------------------------------------------------------------------------
-- Funciones transaccionales
-- ---------------------------------------------------------------------------

/**
 * Registra un pago (total o parcial) de una orden. No permite cobrar más que
 * el saldo cuando la orden ya tiene importe. Idempotente con p_idempotency_key
 * (reintentos de red no duplican el cobro).
 */
create or replace function public.register_payment(
  p_order uuid, p_amount numeric, p_method uuid, p_reference text default null, p_notes text default null,
  p_idempotency_key text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_o public.repair_orders%rowtype;
  v_id uuid;
  v_total numeric;
  v_kind text;
begin
  select * into v_o from public.repair_orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_o.tenant_id, 'payments:register');

  if p_idempotency_key is not null then
    select id into v_id from public.payments where tenant_id = v_o.tenant_id and idempotency_key = p_idempotency_key;
    if v_id is not null then return v_id; end if;
  end if;

  if v_o.status = 'canceled' then raise exception 'repair_canceled'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount'; end if;
  select kind into v_kind from public.payment_methods where id = p_method and tenant_id = v_o.tenant_id and is_active;
  if v_kind is null then raise exception 'invalid_reference'; end if;

  v_total := public.repair_total(v_o);
  if v_total > 0 and v_o.amount_paid + p_amount > v_total then raise exception 'payment_exceeds_balance'; end if;

  insert into public.payments (tenant_id, repair_order_id, customer_id, amount, method_id, cash_register_id, reference, notes, idempotency_key, created_by)
  values (v_o.tenant_id, p_order, v_o.customer_id, round(p_amount, 2), p_method,
          case when v_kind = 'cash' then (select id from public.cash_registers where tenant_id = v_o.tenant_id and closed_at is null) end,
          nullif(trim(p_reference), ''), nullif(trim(p_notes), ''), p_idempotency_key, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.void_payment(p_payment uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_p public.payments%rowtype;
begin
  select * into v_p from public.payments where id = p_payment for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_p.tenant_id, 'payments:void');
  if v_p.voided_at is not null then raise exception 'record_voided'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  if v_p.sale_id is not null then raise exception 'void_sale_instead'; end if;
  if v_p.cash_register_id is not null and exists (select 1 from public.cash_registers where id = v_p.cash_register_id and closed_at is not null) then
    raise exception 'cash_register_closed';
  end if;
  update public.payments set voided_at = now(), voided_by = auth.uid(), void_reason = left(trim(p_reason), 300) where id = p_payment;
end;
$$;

/**
 * Venta de mostrador: descuenta stock, registra la venta y su pago en una
 * sola transacción.
 * p_items: [{product_id?, description?, quantity, unit_price}]
 */
create or replace function public.create_sale(p_tenant uuid, p_customer uuid, p_items jsonb, p_method uuid, p_notes text default null, p_idempotency_key text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_sale uuid := gen_random_uuid();
  v_item jsonb;
  v_p public.products%rowtype;
  v_qty numeric;
  v_price numeric;
  v_total numeric := 0;
  v_cost numeric := 0;
  v_kind text;
  v_existing uuid;
begin
  perform public.assert_can(p_tenant, 'payments:register');
  if p_idempotency_key is not null then
    select sale_id into v_existing from public.payments where tenant_id = p_tenant and idempotency_key = p_idempotency_key;
    if v_existing is not null then return v_existing; end if;
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'items_required'; end if;
  if p_customer is not null and not exists (select 1 from public.customers where id = p_customer and tenant_id = p_tenant) then
    raise exception 'invalid_reference';
  end if;
  select kind into v_kind from public.payment_methods where id = p_method and tenant_id = p_tenant and is_active;
  if v_kind is null then raise exception 'invalid_reference'; end if;

  insert into public.sales (id, tenant_id, number, customer_id, total, notes, created_by)
  values (v_sale, p_tenant, 'V-' || lpad(public.next_counter(p_tenant, 'sale')::text, 6, '0'), p_customer, 0, nullif(trim(p_notes), ''), auth.uid());

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    v_price := (v_item ->> 'unit_price')::numeric;
    if v_qty is null or v_qty <= 0 or v_price is null or v_price < 0 then raise exception 'invalid_quantity'; end if;
    if nullif(v_item ->> 'product_id', '') is not null then
      select * into v_p from public.products where id = (v_item ->> 'product_id')::uuid and tenant_id = p_tenant;
      if not found then raise exception 'invalid_reference'; end if;
      perform public.apply_stock_movement(v_p.id, 'sale', -v_qty, null, 'sale', v_sale, 'Venta');
      insert into public.sale_items (tenant_id, sale_id, product_id, description, quantity, unit_price, unit_cost)
      values (p_tenant, v_sale, v_p.id, v_p.name, v_qty, v_price, v_p.avg_cost);
      v_cost := v_cost + round(v_qty * v_p.avg_cost, 2);
    else
      if char_length(trim(coalesce(v_item ->> 'description', ''))) = 0 then raise exception 'description_required'; end if;
      insert into public.sale_items (tenant_id, sale_id, description, quantity, unit_price)
      values (p_tenant, v_sale, left(trim(v_item ->> 'description'), 160), v_qty, v_price);
    end if;
    v_total := v_total + round(v_qty * v_price, 2);
  end loop;

  update public.sales set total = v_total, cost_total = v_cost where id = v_sale;
  if v_total > 0 then
    insert into public.payments (tenant_id, sale_id, customer_id, amount, method_id, cash_register_id, idempotency_key, created_by)
    values (p_tenant, v_sale, p_customer, v_total, p_method,
            case when v_kind = 'cash' then (select id from public.cash_registers where tenant_id = p_tenant and closed_at is null) end,
            p_idempotency_key, auth.uid());
  end if;
  return v_sale;
end;
$$;

/** Anula una venta: devuelve el stock y anula su pago. */
create or replace function public.void_sale(p_sale uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_s public.sales%rowtype;
  v_item public.sale_items%rowtype;
begin
  select * into v_s from public.sales where id = p_sale for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_s.tenant_id, 'payments:void');
  if v_s.status = 'voided' then raise exception 'record_voided'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  for v_item in select * from public.sale_items where sale_id = p_sale and product_id is not null loop
    perform public.apply_stock_movement(v_item.product_id, 'sale_return', v_item.quantity, v_item.unit_cost, 'sale', p_sale, 'Anulación ' || v_s.number);
  end loop;
  update public.payments set voided_at = now(), voided_by = auth.uid(), void_reason = left(trim(p_reason), 300)
  where sale_id = p_sale and voided_at is null;
  update public.sales set status = 'voided', voided_at = now(), void_reason = left(trim(p_reason), 300) where id = p_sale;
end;
$$;

/**
 * Compra a proveedor: ingresa stock, recalcula costo promedio y, si se pagó,
 * registra el egreso. p_items: [{product_id, quantity, unit_cost}]
 */
create or replace function public.register_purchase(
  p_tenant uuid, p_supplier uuid, p_items jsonb, p_purchased_at date default current_date,
  p_invoice_ref text default null, p_notes text default null, p_paid_method uuid default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_purchase uuid := gen_random_uuid();
  v_item jsonb;
  v_qty numeric;
  v_cost numeric;
  v_total numeric := 0;
  v_number text;
begin
  perform public.assert_can(p_tenant, 'inventory:write');
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'items_required'; end if;
  if p_supplier is not null and not exists (select 1 from public.suppliers where id = p_supplier and tenant_id = p_tenant) then
    raise exception 'invalid_reference';
  end if;
  if p_paid_method is not null then
    perform public.assert_can(p_tenant, 'expenses:write');
  end if;

  v_number := 'C-' || lpad(public.next_counter(p_tenant, 'purchase')::text, 6, '0');
  insert into public.purchases (id, tenant_id, number, supplier_id, purchased_at, invoice_ref, notes, created_by)
  values (v_purchase, p_tenant, v_number, p_supplier, coalesce(p_purchased_at, current_date),
          nullif(trim(p_invoice_ref), ''), nullif(trim(p_notes), ''), auth.uid());

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    v_cost := (v_item ->> 'unit_cost')::numeric;
    if v_qty is null or v_qty <= 0 or v_cost is null or v_cost < 0 then raise exception 'invalid_quantity'; end if;
    if not exists (select 1 from public.products where id = (v_item ->> 'product_id')::uuid and tenant_id = p_tenant) then
      raise exception 'invalid_reference';
    end if;
    insert into public.purchase_items (tenant_id, purchase_id, product_id, quantity, unit_cost)
    values (p_tenant, v_purchase, (v_item ->> 'product_id')::uuid, v_qty, v_cost);
    perform public.apply_stock_movement((v_item ->> 'product_id')::uuid, 'purchase', v_qty, v_cost, 'purchase', v_purchase, v_number);
    v_total := v_total + round(v_qty * v_cost, 2);
  end loop;
  update public.purchases set total = v_total where id = v_purchase;

  if p_paid_method is not null and v_total > 0 then
    insert into public.expenses (tenant_id, category, description, amount, method_id, supplier_id, purchase_id)
    values (p_tenant, 'parts_purchase', 'Compra ' || v_number, v_total, p_paid_method, p_supplier, v_purchase);
  end if;
  return v_purchase;
end;
$$;

-- ---------------------------------------------------------------------------
-- Caja
-- ---------------------------------------------------------------------------
create or replace function public.open_cash_register(p_tenant uuid, p_opening_amount numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.assert_can(p_tenant, 'cash:operate');
  if p_opening_amount is null or p_opening_amount < 0 then raise exception 'invalid_amount'; end if;
  if exists (select 1 from public.cash_registers where tenant_id = p_tenant and closed_at is null) then
    raise exception 'cash_register_already_open';
  end if;
  insert into public.cash_registers (tenant_id, opened_by, opening_amount) values (p_tenant, auth.uid(), round(p_opening_amount, 2))
  returning id into v_id;
  return v_id;
end;
$$;

/** Efectivo esperado: apertura + cobros en efectivo − egresos en efectivo (no anulados). */
create or replace function public.cash_register_expected(p_register uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select r.opening_amount
    + coalesce((select sum(amount) from public.payments where cash_register_id = r.id and voided_at is null), 0)
    - coalesce((select sum(amount) from public.expenses where cash_register_id = r.id and voided_at is null), 0)
  from public.cash_registers r where r.id = p_register
    and r.tenant_id in (select public.my_tenants('cash:operate') union select public.my_tenants('finance:read'));
$$;

create or replace function public.close_cash_register(p_register uuid, p_counted numeric, p_notes text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_r public.cash_registers%rowtype;
  v_expected numeric;
begin
  select * into v_r from public.cash_registers where id = p_register for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_r.tenant_id, 'cash:operate');
  if v_r.closed_at is not null then raise exception 'cash_register_closed'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'invalid_amount'; end if;
  v_expected := public.cash_register_expected(p_register);
  update public.cash_registers set closed_at = now(), closed_by = auth.uid(), expected_amount = v_expected,
    counted_amount = round(p_counted, 2), difference = round(p_counted, 2) - v_expected, notes = nullif(trim(p_notes), '')
  where id = p_register;
end;
$$;

-- ---------------------------------------------------------------------------
-- Libro unificado (vista con los permisos de quien consulta)
-- ---------------------------------------------------------------------------
create view public.financial_transactions with (security_invoker = true) as
  select p.id, p.tenant_id, 'income'::text as kind,
         case when p.sale_id is not null then 'sale' else 'repair' end as category,
         'business'::text as scope, p.amount, p.paid_at as occurred_at, p.method_id, p.cash_register_id,
         'payment'::text as source_type, p.id as source_id, coalesce(p.repair_order_id, p.sale_id) as reference_id,
         p.customer_id, p.reference as description, p.voided_at
  from public.payments p
  union all
  select e.id, e.tenant_id, 'expense', e.category, e.scope, e.amount, e.spent_at, e.method_id, e.cash_register_id,
         'expense', e.id, e.purchase_id, null, e.description, e.voided_at
  from public.expenses e;

/**
 * Resumen financiero de un período [p_from, p_to) para el tenant.
 * Requiere finance:read. Ver la definición de cada concepto en la cabecera.
 */
create or replace function public.finance_summary(p_tenant uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_repairs_revenue numeric; v_repairs_parts numeric; v_repairs_count integer;
  v_sales_revenue numeric; v_sales_cost numeric;
  v_expenses numeric; v_personal numeric; v_collected numeric; v_receivable numeric;
begin
  if not public.has_permission(p_tenant, 'finance:read') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_to <= p_from or p_to - p_from > interval '3700 days' then raise exception 'invalid_range'; end if;

  select coalesce(sum(final_price), 0), coalesce(sum(parts_cost), 0), count(*) into v_repairs_revenue, v_repairs_parts, v_repairs_count
  from public.repair_orders where tenant_id = p_tenant and status = 'delivered' and delivered_at >= p_from and delivered_at < p_to;

  select coalesce(sum(total), 0), coalesce(sum(cost_total), 0) into v_sales_revenue, v_sales_cost
  from public.sales where tenant_id = p_tenant and status = 'completed' and sold_at >= p_from and sold_at < p_to;

  -- Las compras de repuestos son inventario (se reflejan como costo al usarse): no se restan como gasto operativo.
  select coalesce(sum(amount) filter (where scope = 'business' and category <> 'parts_purchase'), 0),
         coalesce(sum(amount) filter (where scope = 'personal'), 0)
  into v_expenses, v_personal
  from public.expenses where tenant_id = p_tenant and voided_at is null and spent_at >= p_from and spent_at < p_to;

  select coalesce(sum(amount), 0) into v_collected
  from public.payments where tenant_id = p_tenant and voided_at is null and paid_at >= p_from and paid_at < p_to;

  select coalesce(sum(public.repair_total(o) - o.amount_paid), 0) into v_receivable
  from public.repair_orders o where o.tenant_id = p_tenant and o.status = 'delivered' and public.repair_total(o) > o.amount_paid;

  return jsonb_build_object(
    'revenue', v_repairs_revenue + v_sales_revenue,
    'repairs_revenue', v_repairs_revenue,
    'repairs_delivered', v_repairs_count,
    'sales_revenue', v_sales_revenue,
    'materials_cost', v_repairs_parts + v_sales_cost,
    'operating_expenses', v_expenses,
    'personal_expenses', v_personal,
    'estimated_profit', v_repairs_revenue + v_sales_revenue - v_repairs_parts - v_sales_cost - v_expenses,
    'collected', v_collected,
    'receivable', v_receivable
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Datos por defecto
-- ---------------------------------------------------------------------------
create or replace function public.seed_finance_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.payment_methods (tenant_id, kind, name, sort_order) values
    (new.id, 'cash', 'Efectivo', 1),
    (new.id, 'transfer', 'Transferencia', 2),
    (new.id, 'mercadopago', 'Mercado Pago', 3),
    (new.id, 'card', 'Tarjeta', 4);
  return new;
end;
$$;
create trigger tenants_seed_finance after insert on public.tenants
  for each row execute function public.seed_finance_defaults();

-- ---------------------------------------------------------------------------
-- Auditoría
-- ---------------------------------------------------------------------------
create trigger payments_audit after insert or update on public.payments for each row execute function public.audit_row();
create trigger expenses_audit after insert or update on public.expenses for each row execute function public.audit_row();
create trigger sales_audit after insert or update on public.sales for each row execute function public.audit_row();
create trigger cash_registers_audit after insert or update on public.cash_registers for each row execute function public.audit_row();
create trigger payment_methods_audit after insert or update or delete on public.payment_methods for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.payment_methods enable row level security;
alter table public.cash_registers enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;

create policy payment_methods_select on public.payment_methods for select to authenticated
  using (tenant_id in (select public.my_member_tenants()));
create policy payment_methods_write on public.payment_methods for all to authenticated
  using (tenant_id in (select public.my_writable_tenants('settings:manage')))
  with check (tenant_id in (select public.my_writable_tenants('settings:manage')));

create policy cash_registers_select on public.cash_registers for select to authenticated
  using (tenant_id in (select public.my_tenants('cash:operate')) or tenant_id in (select public.my_tenants('finance:read')));

create policy sales_select on public.sales for select to authenticated
  using (tenant_id in (select public.my_tenants('payments:register')) or tenant_id in (select public.my_tenants('finance:read')));
create policy sale_items_select on public.sale_items for select to authenticated
  using (tenant_id in (select public.my_tenants('payments:register')) or tenant_id in (select public.my_tenants('finance:read')));

create policy payments_select on public.payments for select to authenticated
  using (tenant_id in (select public.my_tenants('payments:register')) or tenant_id in (select public.my_tenants('finance:read')));

create policy expenses_select on public.expenses for select to authenticated
  using (tenant_id in (select public.my_tenants('finance:read')) or tenant_id in (select public.my_tenants('expenses:write')));
create policy expenses_insert on public.expenses for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('expenses:write')));
-- Solo anular (columnas voided_at / void_reason); finance:read + expenses:write
create policy expenses_update on public.expenses for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('expenses:write')))
  with check (tenant_id in (select public.my_writable_tenants('expenses:write')));

-- ---------------------------------------------------------------------------
-- Privilegios
-- ---------------------------------------------------------------------------
revoke all on table public.payment_methods, public.cash_registers, public.sales, public.sale_items, public.payments, public.expenses
from anon, authenticated;
revoke all on public.financial_transactions from anon, authenticated;

grant select on public.payment_methods to authenticated;
grant insert (tenant_id, kind, name, is_active, sort_order) on public.payment_methods to authenticated;
grant update (name, is_active, sort_order) on public.payment_methods to authenticated;
grant select on public.cash_registers, public.sales, public.sale_items, public.payments to authenticated;
grant select on public.expenses to authenticated;
grant insert (tenant_id, category, scope, description, amount, spent_at, method_id, supplier_id) on public.expenses to authenticated;
grant update (voided_at, void_reason) on public.expenses to authenticated;
grant select on public.financial_transactions to authenticated;

revoke all on function
  public.expenses_before_write(), public.sync_repair_amount_paid(),
  public.register_payment(uuid, numeric, uuid, text, text, text), public.void_payment(uuid, text),
  public.create_sale(uuid, uuid, jsonb, uuid, text, text), public.void_sale(uuid, text),
  public.register_purchase(uuid, uuid, jsonb, date, text, text, uuid),
  public.open_cash_register(uuid, numeric), public.cash_register_expected(uuid), public.close_cash_register(uuid, numeric, text),
  public.finance_summary(uuid, timestamptz, timestamptz), public.seed_finance_defaults()
from public, anon, authenticated;

grant execute on function
  public.register_payment(uuid, numeric, uuid, text, text, text), public.void_payment(uuid, text),
  public.create_sale(uuid, uuid, jsonb, uuid, text, text), public.void_sale(uuid, text),
  public.register_purchase(uuid, uuid, jsonb, date, text, text, uuid),
  public.open_cash_register(uuid, numeric), public.cash_register_expected(uuid), public.close_cash_register(uuid, numeric, text),
  public.finance_summary(uuid, timestamptz, timestamptz)
to authenticated;
