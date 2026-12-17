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
