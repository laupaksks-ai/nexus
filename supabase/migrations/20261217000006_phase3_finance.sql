-- ═══════════════════════════════════════════════════════════════════════════
-- NEXUS REPAIR — Fase 3: soporte de las pantallas de finanzas
--   * Anulación de egresos por función (igual que los pagos), sin poder
--     tocar una caja ya cerrada ni cambiar la fecha de anulación.
--   * Las ventas cobradas en una caja cerrada no se anulan.
--   * Anulación de compras: devuelve el stock, corrige el costo promedio y
--     anula el egreso asociado.
--   * Movimientos de una caja (cobros y egresos) para quien la opera.
--   * Reportes: serie por día/semana/mes y desgloses por medio de pago,
--     categoría de gasto, tipo de servicio y productos.
-- Todos los montos respetan las reglas de docs/ARQUITECTURA.md §4.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- Egresos: fecha razonable y anulación solo por función
-- ---------------------------------------------------------------------------
create or replace function public.expenses_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.tenant_id <> old.tenant_id then raise exception 'tenant_immutable'; end if;
    if old.voided_at is not null then raise exception 'record_voided'; end if;
    if new.voided_at is not null then
      if char_length(trim(coalesce(new.void_reason, ''))) < 3 then raise exception 'reason_required'; end if;
      if old.cash_register_id is not null
         and exists (select 1 from public.cash_registers where id = old.cash_register_id and closed_at is not null) then
        raise exception 'cash_register_closed';
      end if;
      new.voided_at := now();
      new.voided_by := auth.uid();
    end if;
    return new;
  end if;
  if not exists (select 1 from public.payment_methods m where m.id = new.method_id and m.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if new.supplier_id is not null and not exists (select 1 from public.suppliers s where s.id = new.supplier_id and s.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if new.spent_at > now() + interval '1 day' then raise exception 'invalid_date'; end if;
  new.created_by := coalesce(new.created_by, auth.uid());
  new.voided_at := null;
  new.voided_by := null;
  new.void_reason := null;
  if (select kind from public.payment_methods where id = new.method_id) = 'cash' then
    new.cash_register_id := (select id from public.cash_registers where tenant_id = new.tenant_id and closed_at is null);
  else
    new.cash_register_id := null;
  end if;
  return new;
end;
$$;

drop policy expenses_update on public.expenses;
revoke update on public.expenses from authenticated;

create or replace function public.void_expense(p_expense uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_e public.expenses%rowtype;
begin
  select * into v_e from public.expenses where id = p_expense for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_e.tenant_id, 'expenses:write');
  if v_e.voided_at is not null then raise exception 'record_voided'; end if;
  if v_e.purchase_id is not null then raise exception 'void_purchase_instead'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  update public.expenses set voided_at = now(), void_reason = left(trim(p_reason), 300) where id = p_expense;
end;
$$;

-- ---------------------------------------------------------------------------
-- Ventas: no se anula una venta cobrada en efectivo en una caja ya cerrada
-- ---------------------------------------------------------------------------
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
  if exists (select 1 from public.payments p join public.cash_registers r on r.id = p.cash_register_id
             where p.sale_id = p_sale and p.voided_at is null and r.closed_at is not null) then
    raise exception 'cash_register_closed';
  end if;
  for v_item in select * from public.sale_items where sale_id = p_sale and product_id is not null loop
    perform public.apply_stock_movement(v_item.product_id, 'sale_return', v_item.quantity, v_item.unit_cost, 'sale', p_sale, 'Anulación ' || v_s.number);
  end loop;
  update public.payments set voided_at = now(), voided_by = auth.uid(), void_reason = left(trim(p_reason), 300)
  where sale_id = p_sale and voided_at is null;
  update public.sales set status = 'voided', voided_at = now(), void_reason = left(trim(p_reason), 300) where id = p_sale;
end;
$$;

-- ---------------------------------------------------------------------------
-- Compras: anulación
-- ---------------------------------------------------------------------------
alter table public.purchases
  add column status text not null default 'completed' check (status in ('completed', 'voided')),
  add column voided_at timestamptz,
  add column voided_by uuid references auth.users (id) on delete set null,
  add column void_reason text check (char_length(void_reason) <= 300);

alter table public.stock_movements drop constraint stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check
  check (kind in ('initial', 'purchase', 'purchase_return', 'sale', 'sale_return', 'repair_use', 'repair_return', 'adjustment'));

/**
 * Anula una compra cargada por error: retira del stock lo que ingresó (falla
 * si ya se usó), revierte su efecto en el costo promedio y anula el egreso.
 */
create or replace function public.void_purchase(p_purchase uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_pu public.purchases%rowtype;
  v_item public.purchase_items%rowtype;
  v_p public.products%rowtype;
  v_expense public.expenses%rowtype;
begin
  select * into v_pu from public.purchases where id = p_purchase for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_pu.tenant_id, 'inventory:write');
  if v_pu.status = 'voided' then raise exception 'record_voided'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;

  select * into v_expense from public.expenses where purchase_id = p_purchase and voided_at is null;
  if found then
    perform public.assert_can(v_pu.tenant_id, 'expenses:write');
    if v_expense.cash_register_id is not null
       and exists (select 1 from public.cash_registers where id = v_expense.cash_register_id and closed_at is not null) then
      raise exception 'cash_register_closed';
    end if;
  end if;

  for v_item in select * from public.purchase_items where purchase_id = p_purchase loop
    select * into v_p from public.products where id = v_item.product_id for update;
    if v_p.stock < v_item.quantity then raise exception 'insufficient_stock'; end if;
    if v_p.stock - v_item.quantity > 0 then
      update public.products
         set avg_cost = greatest(round((v_p.stock * v_p.avg_cost - v_item.quantity * v_item.unit_cost) / (v_p.stock - v_item.quantity), 2), 0)
       where id = v_p.id;
    end if;
    perform public.apply_stock_movement(v_item.product_id, 'purchase_return', -v_item.quantity, v_item.unit_cost,
                                        'purchase', p_purchase, 'Anulación ' || v_pu.number);
  end loop;

  if v_expense.id is not null then
    update public.expenses set voided_at = now(), void_reason = left('Compra anulada: ' || trim(p_reason), 300) where id = v_expense.id;
  end if;
  update public.purchases set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = left(trim(p_reason), 300)
   where id = p_purchase;
end;
$$;

-- ---------------------------------------------------------------------------
-- Caja: movimientos (cobros y egresos), visibles para quien la opera
-- ---------------------------------------------------------------------------
create or replace function public.cash_register_movements(p_register uuid)
returns table (
  id uuid, kind text, occurred_at timestamptz, amount numeric, description text,
  repair_order_id uuid, order_number text, sale_id uuid, sale_number text, voided_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.cash_registers where cash_registers.id = p_register;
  if v_tenant is null then raise exception 'not_found'; end if;
  if not (public.has_permission(v_tenant, 'cash:operate') or public.has_permission(v_tenant, 'finance:read')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select p.id, 'income'::text, p.paid_at, p.amount,
           coalesce(nullif(p.reference, ''), case when p.sale_id is not null then 'Venta' else 'Cobro de reparación' end),
           p.repair_order_id, o.order_number, p.sale_id, s.number, p.voided_at
      from public.payments p
      left join public.repair_orders o on o.id = p.repair_order_id
      left join public.sales s on s.id = p.sale_id
     where p.cash_register_id = p_register
    union all
    select e.id, 'expense'::text, e.created_at, e.amount, e.description, null, null, null, null, e.voided_at
      from public.expenses e
     where e.cash_register_id = p_register
    order by 3 desc;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reportes
-- ---------------------------------------------------------------------------

/**
 * Serie temporal del período [p_from, p_to) agrupada por día, semana o mes
 * en la zona horaria del negocio. Incluye los intervalos sin movimiento.
 */
create or replace function public.finance_series(p_tenant uuid, p_from timestamptz, p_to timestamptz, p_bucket text default 'day')
returns table (bucket date, revenue numeric, materials numeric, expenses numeric, profit numeric, collected numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz text;
  v_unit text := case p_bucket when 'month' then 'month' when 'week' then 'week' else 'day' end;
begin
  if not public.has_permission(p_tenant, 'finance:read') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_to <= p_from or p_to - p_from > interval '3700 days' then raise exception 'invalid_range'; end if;
  if v_unit = 'day' and p_to - p_from > interval '400 days' then raise exception 'invalid_range'; end if;
  select timezone into v_tz from public.tenants where id = p_tenant;

  return query
  with buckets as (
    select generate_series(
             date_trunc(v_unit, p_from at time zone v_tz),
             date_trunc(v_unit, (p_to - interval '1 microsecond') at time zone v_tz),
             ('1 ' || v_unit)::interval)::date as b
  ),
  rev as (
    select date_trunc(v_unit, delivered_at at time zone v_tz)::date b, sum(final_price) amount, sum(parts_cost) cost
      from public.repair_orders
     where tenant_id = p_tenant and status = 'delivered' and delivered_at >= p_from and delivered_at < p_to
     group by 1
    union all
    select date_trunc(v_unit, sold_at at time zone v_tz)::date, sum(total), sum(cost_total)
      from public.sales
     where tenant_id = p_tenant and status = 'completed' and sold_at >= p_from and sold_at < p_to
     group by 1
  ),
  exp as (
    select date_trunc(v_unit, spent_at at time zone v_tz)::date b, sum(amount) amount
      from public.expenses
     where tenant_id = p_tenant and voided_at is null and scope = 'business' and category <> 'parts_purchase'
       and spent_at >= p_from and spent_at < p_to
     group by 1
  ),
  col as (
    select date_trunc(v_unit, paid_at at time zone v_tz)::date b, sum(amount) amount
      from public.payments
     where tenant_id = p_tenant and voided_at is null and paid_at >= p_from and paid_at < p_to
     group by 1
  )
  select bk.b,
         coalesce((select sum(r.amount) from rev r where r.b = bk.b), 0),
         coalesce((select sum(r.cost) from rev r where r.b = bk.b), 0),
         coalesce((select e.amount from exp e where e.b = bk.b), 0),
         coalesce((select sum(r.amount) - sum(r.cost) from rev r where r.b = bk.b), 0) - coalesce((select e.amount from exp e where e.b = bk.b), 0),
         coalesce((select c.amount from col c where c.b = bk.b), 0)
    from buckets bk
   order by bk.b;
end;
$$;

/** Desgloses del período: cobros por medio, gastos por categoría, rentabilidad por servicio y productos. */
create or replace function public.finance_breakdown(p_tenant uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission(p_tenant, 'finance:read') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_to <= p_from or p_to - p_from > interval '3700 days' then raise exception 'invalid_range'; end if;

  return jsonb_build_object(
    'collected_by_method', coalesce((
      select jsonb_agg(x order by x.amount desc) from (
        select m.name, m.kind, sum(p.amount) amount, count(*) payments
          from public.payments p join public.payment_methods m on m.id = p.method_id
         where p.tenant_id = p_tenant and p.voided_at is null and p.paid_at >= p_from and p.paid_at < p_to
         group by m.name, m.kind) x), '[]'::jsonb),
    'expenses_by_category', coalesce((
      select jsonb_agg(x order by x.amount desc) from (
        select category, scope, sum(amount) amount, count(*) entries
          from public.expenses
         where tenant_id = p_tenant and voided_at is null and spent_at >= p_from and spent_at < p_to
         group by category, scope) x), '[]'::jsonb),
    'by_service', coalesce((
      select jsonb_agg(x order by x.profit desc) from (
        select coalesce(nullif(trim(service_type), ''), 'Sin tipo') service_type, count(*) orders,
               sum(final_price) revenue, sum(parts_cost) materials, sum(final_price) - sum(parts_cost) profit
          from public.repair_orders
         where tenant_id = p_tenant and status = 'delivered' and delivered_at >= p_from and delivered_at < p_to
         group by 1) x), '[]'::jsonb),
    'top_products', coalesce((
      select jsonb_agg(x order by x.quantity desc) from (
        select pr.name, sum(u.quantity) quantity, sum(u.revenue) revenue, sum(u.cost) cost
          from (
            select si.product_id, si.quantity, si.quantity * si.unit_price revenue, si.quantity * si.unit_cost cost
              from public.sale_items si join public.sales s on s.id = si.sale_id
             where s.tenant_id = p_tenant and s.status = 'completed' and s.sold_at >= p_from and s.sold_at < p_to
               and si.product_id is not null
            union all
            select rp.product_id, rp.quantity, rp.quantity * rp.unit_price, rp.quantity * rp.unit_cost
              from public.repair_parts rp join public.repair_orders o on o.id = rp.repair_order_id
             where o.tenant_id = p_tenant and o.status = 'delivered' and o.delivered_at >= p_from and o.delivered_at < p_to
               and rp.reverted_at is null and rp.product_id is not null
          ) u join public.products pr on pr.id = u.product_id
         group by pr.name
         order by 2 desc
         limit 10) x), '[]'::jsonb)
  );
end;
$$;

/**
 * Totales de cobros (no anulados) por medio de pago en [p_from, p_to).
 * SECURITY INVOKER: solo suma lo que el usuario puede ver por RLS
 * (quien registra pagos o tiene finanzas).
 */
create or replace function public.payments_totals(p_tenant uuid, p_from timestamptz, p_to timestamptz)
returns table (method_id uuid, method_name text, kind text, amount numeric, payments bigint)
language sql stable security invoker set search_path = '' as $$
  select m.id, m.name, m.kind, coalesce(sum(p.amount), 0), count(p.id)
    from public.payments p join public.payment_methods m on m.id = p.method_id
   where p.tenant_id = p_tenant and p.voided_at is null and p.paid_at >= p_from and p.paid_at < p_to
   group by m.id, m.name, m.kind, m.sort_order
   order by m.sort_order;
$$;

-- ---------------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------------
revoke all on function
  public.void_expense(uuid, text), public.void_purchase(uuid, text), public.cash_register_movements(uuid),
  public.finance_series(uuid, timestamptz, timestamptz, text), public.finance_breakdown(uuid, timestamptz, timestamptz),
  public.payments_totals(uuid, timestamptz, timestamptz)
from public, anon, authenticated;

grant execute on function
  public.void_expense(uuid, text), public.void_purchase(uuid, text), public.cash_register_movements(uuid),
  public.finance_series(uuid, timestamptz, timestamptz, text), public.finance_breakdown(uuid, timestamptz, timestamptz),
  public.payments_totals(uuid, timestamptz, timestamptz)
to authenticated;

create trigger purchases_audit after insert or update on public.purchases for each row execute function public.audit_row();
