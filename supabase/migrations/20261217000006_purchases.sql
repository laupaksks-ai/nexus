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
