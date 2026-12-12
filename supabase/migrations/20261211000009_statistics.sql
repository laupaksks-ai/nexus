-- =============================================================================
-- VETGUARD · Estadísticas y tendencias (SECURITY INVOKER: respeta RLS).
-- =============================================================================

create or replace function public.statistics_summary(p_org uuid, p_from date, p_to date)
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
  if p_to < p_from or p_to - p_from > 3660 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;

  with live as (
    select id, species_id, establishment_id, health_status
    from public.animals
    where org_id = p_org and archived_at is null and health_status not in ('deceased', 'transferred')
  ),
  inc as (
    select * from public.incidents
    where org_id = p_org and status <> 'dismissed'
      and occurred_at >= p_from and occurred_at < p_to + 1
  ),
  insp as (
    select * from public.inspections
    where org_id = p_org and voided_at is null
      and performed_at >= p_from and performed_at < p_to + 1
  ),
  months as (
    select generate_series(date_trunc('month', p_from::timestamp), date_trunc('month', p_to::timestamp), interval '1 month')::date as m
  )
  select jsonb_build_object(
    'species', coalesce((
      select jsonb_agg(jsonb_build_object(
        'species_id', s.id,
        'name', s.name,
        'animals', (select count(*) from live l where l.species_id = s.id),
        'follow_up', (select count(*) from live l where l.species_id = s.id and l.health_status in ('observation', 'sick', 'treatment', 'isolation')),
        'incidents', (select count(*) from inc i where i.species_id = s.id),
        'inspections', (select count(*) from insp i where i.species_id = s.id),
        'vaccinated_365', (
          select count(distinct h.animal_id) from public.health_events h join live l on l.id = h.animal_id
          where h.org_id = p_org and l.species_id = s.id and h.kind = 'vaccination' and h.voided_at is null and h.event_date > p_to - 365
        ),
        'dewormed_180', (
          select count(distinct h.animal_id) from public.health_events h join live l on l.id = h.animal_id
          where h.org_id = p_org and l.species_id = s.id and h.kind = 'deworming' and h.voided_at is null and h.event_date > p_to - 180
        )
      ) order by s.name)
      from public.species s
      where s.org_id = p_org and (s.active or exists (select 1 from live l where l.species_id = s.id))
    ), '[]'::jsonb),
    'monthly', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month', mo.m,
        'incidents', (select count(*) from inc i where date_trunc('month', i.occurred_at)::date = mo.m),
        'severe', (select count(*) from inc i where date_trunc('month', i.occurred_at)::date = mo.m and i.severity in ('high', 'critical')),
        'inspections', (select count(*) from insp i where date_trunc('month', i.performed_at)::date = mo.m)
      ) order by mo.m)
      from months mo
    ), '[]'::jsonb),
    'severity', coalesce((select jsonb_object_agg(severity, n) from (select severity, count(*) n from inc group by severity) x), '{}'::jsonb),
    'top_signs', coalesce((
      select jsonb_agg(jsonb_build_object('sign', sign, 'count', n) order by n desc, sign)
      from (
        select sign, count(*) n from (
          select unnest(signs) sign from inc
          union all
          select unnest(clinical_signs) from insp
        ) u group by sign order by n desc, sign limit 12
      ) x
    ), '[]'::jsonb),
    'recurrent_animals', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'incidents', x.n, 'last', x.last) order by x.n desc, x.last desc)
      from (
        select animal_id, count(*) n, max(occurred_at) last from inc where animal_id is not null group by animal_id having count(*) >= 2 order by count(*) desc limit 15
      ) x join public.animals a on a.id = x.animal_id
    ), '[]'::jsonb),
    'by_establishment', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'zone', e.zone, 'incidents', x.n, 'outbreaks', x.o) order by x.n desc)
      from (
        select establishment_id, count(*) n, count(*) filter (where suspected_outbreak) o from inc where establishment_id is not null group by establishment_id
      ) x join public.establishments e on e.id = x.establishment_id
    ), '[]'::jsonb),
    'outbreaks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'code', i.code, 'title', i.title, 'occurred_at', i.occurred_at, 'status', i.status,
        'affected', i.affected_count, 'establishment', e.name, 'zoonotic', i.zoonotic_suspicion, 'vet_notified', i.vet_notified
      ) order by i.occurred_at desc)
      from inc i left join public.establishments e on e.id = i.establishment_id
      where i.suspected_outbreak
    ), '[]'::jsonb),
    'by_inspector', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', inspector_id, 'count', n) order by n desc)
      from (select inspector_id, count(*) n from insp where inspector_id is not null group by inspector_id) x
    ), '[]'::jsonb),
    'resolution_days', (
      select round(avg(extract(epoch from (resolved_at - occurred_at)) / 86400)::numeric, 1)
      from inc where resolved_at is not null
    ),
    'totals', jsonb_build_object(
      'incidents', (select count(*) from inc),
      'inspections', (select count(*) from insp),
      'animals', (select count(*) from live),
      'health_events', (select count(*) from public.health_events h where h.org_id = p_org and h.voided_at is null and h.event_date between p_from and p_to)
    )
  ) into v;
  return v;
end;
$$;

grant execute on function public.statistics_summary(uuid, date, date) to authenticated;
