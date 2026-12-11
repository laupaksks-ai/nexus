-- =============================================================================
-- VETGUARD · Resúmenes agregados para panel, estadísticas y mapa.
-- Funciones SECURITY INVOKER: respetan RLS (cada usuario solo agrega lo que
-- puede leer). Se calculan en la base para escalar a miles de animales sin
-- transferir filas al servidor de la aplicación.
-- =============================================================================

create or replace function public.dashboard_summary(p_org uuid, p_today date default current_date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v jsonb;
begin
  if not public.is_org_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with a as (
    select id, species_id, health_status, establishment_id
    from public.animals
    where org_id = p_org and archived_at is null
  ),
  live as (
    select * from a where health_status not in ('deceased', 'transferred')
  ),
  t as (
    select kind, due_date from public.tasks where org_id = p_org and status = 'pending'
  ),
  weeks as (
    select generate_series(
      date_trunc('week', p_today::timestamp)::date - 77,
      date_trunc('week', p_today::timestamp)::date,
      interval '7 days'
    )::date as week
  )
  select jsonb_build_object(
    'animals_total', (select count(*) from live),
    'animals_registered', (select count(*) from a),
    'follow_up', (select count(*) from live where health_status in ('observation', 'sick', 'treatment', 'isolation')),
    'by_species', coalesce((
      select jsonb_agg(jsonb_build_object('species_id', s.id, 'name', s.name, 'count', x.n) order by x.n desc)
      from (select species_id, count(*) n from live group by species_id) x
      join public.species s on s.id = x.species_id
    ), '[]'::jsonb),
    'by_status', coalesce((
      select jsonb_object_agg(health_status, n) from (select health_status, count(*) n from a group by health_status) x
    ), '{}'::jsonb),
    'incidents_active', (select count(*) from public.incidents where org_id = p_org and status in ('open', 'monitoring')),
    'incidents_critical', (select count(*) from public.incidents where org_id = p_org and status in ('open', 'monitoring') and severity in ('high', 'critical')),
    'outbreaks_suspected', (select count(*) from public.incidents where org_id = p_org and status in ('open', 'monitoring') and suspected_outbreak),
    'alerts', coalesce((
      select jsonb_object_agg(severity, n) from (
        select severity, count(*) n from public.alerts where org_id = p_org and status in ('open', 'acknowledged') group by severity
      ) x
    ), '{}'::jsonb),
    'inspections_30d', (select count(*) from public.inspections where org_id = p_org and voided_at is null and performed_at >= p_today - 30),
    'inspections_month', (select count(*) from public.inspections where org_id = p_org and voided_at is null and performed_at >= date_trunc('month', p_today::timestamp)),
    'vaccinations_upcoming', (select count(*) from t where kind = 'vaccination' and due_date between p_today and p_today + 30),
    'vaccinations_overdue', (select count(*) from t where kind = 'vaccination' and due_date < p_today),
    'dewormings_pending', (select count(*) from t where kind = 'deworming' and due_date <= p_today + 30),
    'tasks_overdue', (select count(*) from t where due_date < p_today),
    'tasks_today', (select count(*) from t where due_date = p_today),
    'activity', coalesce((
      select jsonb_agg(jsonb_build_object(
        'week', w.week,
        'inspections', (select count(*) from public.inspections i where i.org_id = p_org and i.voided_at is null and i.performed_at >= w.week and i.performed_at < w.week + 7),
        'incidents', (select count(*) from public.incidents n where n.org_id = p_org and n.occurred_at >= w.week and n.occurred_at < w.week + 7)
      ) order by w.week)
      from weeks w
    ), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;

grant execute on function public.dashboard_summary(uuid, date) to authenticated;
