-- =============================================================================
-- KIOSKO NEXUS — 0012 Estadísticas por producto y registro de NEXUS AI
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Estadísticas por producto en un período: unidades, facturación, ganancia,
-- participación, cobertura de stock (días que alcanza al ritmo de venta) y
-- productos con stock que no se vendieron. La ganancia solo se devuelve a
-- quien tiene products:view_cost.
-- ---------------------------------------------------------------------------
create or replace function public.product_stats(p_org uuid, p_from date, p_to date, p_limit integer default 200)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cost   boolean;
  v_days   integer;
  v_limit  integer := least(greatest(coalesce(p_limit, 200), 1), 1000);
  v_result jsonb;
begin
  if auth.uid() is null or not (public.has_permission(p_org, 'stats:view') or public.has_permission(p_org, 'dashboard:view')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 3660 then
    raise exception 'invalid_range' using errcode = 'P0001';
  end if;
  v_cost := public.has_permission(p_org, 'products:view_cost');
  v_days := p_to - p_from + 1;

  with sold as (
    select i.product_id,
           sum(i.quantity) qty,
           sum(i.line_total) revenue,
           sum(i.line_total - round(i.quantity * i.unit_cost, 2)) profit,
           count(distinct i.sale_id) tickets,
           max(s.created_at) last_sale
    from public.sale_items i
    join public.sales s on s.id = i.sale_id
    where s.org_id = p_org and s.status = 'completed' and s.local_date between p_from and p_to and i.product_id is not null
    group by i.product_id
  ),
  total as (select coalesce(sum(revenue), 0) t from sold)
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'days', v_days,
    'view_cost', v_cost,
    'products_sold', (select count(*) from sold),
    'products', coalesce((
      select jsonb_agg(x order by x.revenue desc)
      from (
        select p.id, p.name, p.unit, c.name as category, p.stock, p.sale_price,
               sold.qty as quantity, sold.revenue, sold.tickets, sold.last_sale,
               case when v_cost then sold.profit end as profit,
               case when v_cost and sold.revenue > 0 then round(sold.profit / sold.revenue * 100, 1) end as margin_pct,
               case when (select t from total) > 0 then round(sold.revenue / (select t from total) * 100, 2) else 0 end as share_pct,
               round(sold.qty / v_days, 3) as daily_qty,
               case when sold.qty > 0 and p.stock > 0 then round(p.stock / (sold.qty / v_days), 1) end as days_cover
        from sold
        join public.products p on p.id = sold.product_id
        left join public.categories c on c.id = p.category_id
        order by sold.revenue desc
        limit v_limit
      ) x
    ), '[]'::jsonb),
    'not_sold', coalesce((
      select jsonb_agg(x order by x.stock_value desc)
      from (
        select p.id, p.name, p.unit, p.stock, round(p.stock * p.sale_price, 2) as stock_value,
               (select max(m.created_at) from public.stock_movements m where m.product_id = p.id and m.type = 'sale') as last_sale
        from public.products p
        where p.org_id = p_org and p.active and p.stock > 0
          and not exists (select 1 from sold where sold.product_id = p.id)
        order by p.stock * p.sale_price desc
        limit v_limit
      ) x
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

revoke execute on function public.product_stats(uuid, date, date, integer) from public, anon;
grant execute on function public.product_stats(uuid, date, date, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- NEXUS AI: historial de preguntas y respuestas de cada usuario. Sirve para
-- mostrar la conversación, auditar qué datos se consultaron y aplicar el
-- límite diario por comercio. Cada usuario ve solo lo suyo y puede ocultarlo
-- ("borrar historial"); las filas se conservan para que el límite no se evada.
-- ---------------------------------------------------------------------------
create table public.ai_messages (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations (id) on delete cascade,
  user_id        uuid not null references auth.users (id) on delete cascade default auth.uid(),
  question       text not null check (char_length(question) between 1 and 2000),
  answer         text check (char_length(answer) <= 20000),
  tools          jsonb not null default '[]'::jsonb,
  input_tokens   integer not null default 0,
  output_tokens  integer not null default 0,
  status         text not null default 'ok' check (status in ('ok', 'error', 'refused')),
  hidden_at      timestamptz,
  created_at     timestamptz not null default now(),
  check (status = 'error' or answer is not null)
);
create index ai_messages_user_idx on public.ai_messages (org_id, user_id, created_at desc);
create index ai_messages_org_day_idx on public.ai_messages (org_id, created_at);

alter table public.ai_messages enable row level security;
create policy ai_messages_read on public.ai_messages for select to authenticated
  using (user_id = auth.uid() and public.is_org_member(org_id));
create policy ai_messages_insert on public.ai_messages for insert to authenticated
  with check (user_id = auth.uid() and public.has_permission(org_id, 'ai:use'));
create policy ai_messages_hide on public.ai_messages for update to authenticated
  using (user_id = auth.uid() and public.is_org_member(org_id))
  with check (user_id = auth.uid() and public.is_org_member(org_id));
grant select on public.ai_messages to authenticated;
grant update (hidden_at) on public.ai_messages to authenticated;
grant insert (org_id, question, answer, tools, input_tokens, output_tokens, status) on public.ai_messages to authenticated;

-- Consultas del comercio en el día (hora local), para el límite diario.
create or replace function public.ai_usage_today(p_org uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
begin
  if not public.has_permission(p_org, 'ai:use') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select timezone into v_tz from public.organizations where id = p_org;
  return (
    select count(*)::int from public.ai_messages
    where org_id = p_org
      and created_at >= (date_trunc('day', now() at time zone v_tz) at time zone v_tz)
  );
end;
$$;

revoke execute on function public.ai_usage_today(uuid) from public, anon;
grant execute on function public.ai_usage_today(uuid) to authenticated;
