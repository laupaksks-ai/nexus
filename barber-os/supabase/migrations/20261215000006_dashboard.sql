-- =============================================================================
-- BARBER OS — 0006 Métricas del panel
-- =============================================================================
-- SECURITY INVOKER: las métricas se calculan bajo el JWT del usuario, así que
-- RLS limita los datos (un barbero solo suma sus turnos; sin permiso de
-- finanzas los importes vuelven NULL, nunca 0 engañoso).
-- Los días se interpretan en la zona horaria de la barbería.
-- =============================================================================

create or replace function public.dashboard_period(
  p_tenant uuid, p_tz text, p_from date, p_to date, p_scope uuid, p_money boolean
)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with bounds as (
    select (p_from::timestamp at time zone p_tz) as lo, ((p_to + 1)::timestamp at time zone p_tz) as hi
  ),
  appts as (
    select a.status, extract(epoch from (a.ends_at - a.starts_at)) / 60 as minutes
    from public.appointments a, bounds b
    where a.tenant_id = p_tenant and a.starts_at >= b.lo and a.starts_at < b.hi
      and (p_scope is null or a.employee_id = p_scope)
  ),
  staff as (
    select e.id from public.employees e
    where e.tenant_id = p_tenant and e.active and (p_scope is null or e.id = p_scope)
  ),
  available as (
    select coalesce(sum(
      extract(epoch from (wh.end_time - wh.start_time)) / 60
      - coalesce((
          select sum(greatest(0, extract(epoch from (least(br.end_time, wh.end_time) - greatest(br.start_time, wh.start_time))) / 60))
          from public.breaks br
          where br.employee_id = wh.employee_id and br.weekday = wh.weekday
        ), 0)
    ), 0) as minutes
    from generate_series(p_from, p_to, interval '1 day') as d(day)
    join public.working_hours wh on wh.weekday = extract(dow from d.day)::smallint
    join staff s on s.id = wh.employee_id
    where wh.tenant_id = p_tenant
  ),
  money as (
    select
      coalesce(sum(p.amount), 0) as revenue,
      coalesce(sum(p.amount) filter (where p.kind = 'tip'), 0) as tips
    from public.payments p, bounds b
    where p.tenant_id = p_tenant and p.paid_at >= b.lo and p.paid_at < b.hi
      and (p_scope is null or p.employee_id = p_scope)
  ),
  agg as (
    select
      count(*) filter (where status <> 'cancelled') as total,
      count(*) filter (where status = 'completed') as completed,
      count(*) filter (where status = 'cancelled') as cancelled,
      count(*) filter (where status = 'no_show') as no_show,
      count(*) filter (where status in ('pending', 'confirmed')) as scheduled,
      coalesce(sum(minutes) filter (where status in ('pending', 'confirmed', 'completed')), 0) as booked_minutes
    from appts
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'appointments', agg.total,
    'completed', agg.completed,
    'cancelled', agg.cancelled,
    'no_show', agg.no_show,
    'scheduled', agg.scheduled,
    'booked_minutes', round(agg.booked_minutes),
    'available_minutes', round(available.minutes),
    'occupancy', case when available.minutes > 0 then round(agg.booked_minutes / available.minutes, 4) end,
    'revenue', case when p_money then money.revenue end,
    'tips', case when p_money then money.tips end,
    'avg_ticket', case when p_money and agg.completed > 0 then round((money.revenue - money.tips) / agg.completed, 2) end,
    'new_customers', (
      select count(*) from public.customers c, bounds b
      where c.tenant_id = p_tenant and c.created_at >= b.lo and c.created_at < b.hi
    ),
    'active_staff', (select count(*) from staff)
  )
  from agg, available, money;
$$;

create or replace function public.dashboard_summary(p_tenant uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_tz text;
  v_days integer;
  v_scope uuid;
  v_money boolean;
  v_today date;
  v_month date;
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.has_permission(p_tenant, 'dashboard:view') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;

  select timezone into v_tz from public.tenants where id = p_tenant;
  v_days := p_to - p_from + 1;
  v_money := public.has_permission(p_tenant, 'finance:view');
  if not public.has_permission(p_tenant, 'appointments:view_all') then
    select id into v_scope from public.employees where tenant_id = p_tenant and user_id = (select auth.uid());
    -- Sin ficha de empleado no hay agenda propia: alcance vacío.
    v_scope := coalesce(v_scope, '00000000-0000-0000-0000-000000000000'::uuid);
  end if;
  v_today := (now() at time zone v_tz)::date;
  v_month := date_trunc('month', v_today)::date;

  return jsonb_build_object(
    'timezone', v_tz,
    'can_view_money', v_money,
    'scoped_to_own', v_scope is not null,
    'range', public.dashboard_period(p_tenant, v_tz, p_from, p_to, v_scope, v_money),
    'previous', public.dashboard_period(p_tenant, v_tz, p_from - v_days, p_to - v_days, v_scope, v_money),
    'today', public.dashboard_period(p_tenant, v_tz, v_today, v_today, v_scope, v_money),
    'month', public.dashboard_period(p_tenant, v_tz, v_month, v_today, v_scope, v_money),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'date', d.day::date,
        'appointments', coalesce(a.n, 0),
        'revenue', case when v_money then coalesce(p.total, 0) end
      ) order by d.day), '[]'::jsonb)
      from generate_series(p_from, p_to, interval '1 day') as d(day)
      left join (
        select (starts_at at time zone v_tz)::date as day, count(*) as n
        from public.appointments
        where tenant_id = p_tenant and status <> 'cancelled'
          and starts_at >= (p_from::timestamp at time zone v_tz) and starts_at < ((p_to + 1)::timestamp at time zone v_tz)
          and (v_scope is null or employee_id = v_scope)
        group by 1
      ) a on a.day = d.day::date
      left join (
        select (paid_at at time zone v_tz)::date as day, sum(amount) as total
        from public.payments
        where tenant_id = p_tenant
          and paid_at >= (p_from::timestamp at time zone v_tz) and paid_at < ((p_to + 1)::timestamp at time zone v_tz)
          and (v_scope is null or employee_id = v_scope)
        group by 1
      ) p on p.day = d.day::date
    )
  );
end;
$$;

revoke execute on function public.dashboard_period(uuid, text, date, date, uuid, boolean) from public, anon;
revoke execute on function public.dashboard_summary(uuid, date, date) from public, anon;
grant execute on function public.dashboard_period(uuid, text, date, date, uuid, boolean) to authenticated;
grant execute on function public.dashboard_summary(uuid, date, date) to authenticated;
