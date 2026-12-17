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
