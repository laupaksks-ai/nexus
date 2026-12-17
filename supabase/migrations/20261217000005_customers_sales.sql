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
