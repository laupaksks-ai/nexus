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
