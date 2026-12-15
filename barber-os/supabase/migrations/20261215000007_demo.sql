-- =============================================================================
-- BARBER OS — 0007 Barbería de demostración (datos ficticios)
-- =============================================================================
-- Crea, para el usuario actual, UNA barbería marcada is_demo = true con datos
-- inventados (nombres genéricos, teléfonos +54 9 11 0000-XXXX que no existen).
-- La interfaz la identifica siempre como demostración. Nunca se mezcla con
-- datos reales: es un tenant separado.
-- =============================================================================

create or replace function public.create_demo_tenant()
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_tenant uuid;
  v_tz text := 'America/Argentina/Buenos_Aires';
  v_plan uuid;
  v_emp uuid[];
  v_srv uuid[];
  v_srv_price numeric[] := array[9000, 6000, 13500, 4500, 7000];
  v_srv_min int[] := array[40, 30, 60, 15, 30];
  v_cust uuid[];
  v_first text[] := array['Juan','Mateo','Santiago','Tomás','Lucas','Benjamín','Martín','Nicolás','Facundo','Agustín','Franco','Joaquín','Thiago','Lautaro','Bruno'];
  v_last text[] := array['Pérez','Gómez','Fernández','López','Díaz','Martínez','Romero','Sosa','Torres','Álvarez'];
  v_day date;
  v_today date;
  v_hour int;
  v_e int;
  v_s int;
  v_c uuid;
  v_start timestamptz;
  v_status public.appointment_status;
  v_appt uuid;
  v_method public.payment_method;
  i int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if exists (select 1 from public.tenants where created_by = v_uid and is_demo) then
    raise exception 'demo_exists' using errcode = 'P0001';
  end if;

  insert into public.tenants (name, slug, phone, address, city, timezone, is_demo, created_by)
  values ('Barbería Demo', 'demo-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
          '+5491100000000', 'Av. Ficticia 1234', 'Buenos Aires', v_tz, true, v_uid)
  returning id into v_tenant;

  insert into public.memberships (tenant_id, user_id, role) values (v_tenant, v_uid, 'owner');
  select id into v_plan from public.plans where is_default limit 1;
  insert into public.subscriptions (tenant_id, plan_id, status, trial_ends_at)
  values (v_tenant, v_plan, 'trial', now() + interval '14 days');

  -- Equipo
  insert into public.employees (tenant_id, user_id, display_name, color, commission_rate)
  values (v_tenant, v_uid, 'Vos (dueño)', '#e4e4e7', 0);
  insert into public.employees (tenant_id, display_name, color, commission_rate) values
    (v_tenant, 'Barbero Demo A', '#a1a1aa', 40),
    (v_tenant, 'Barbero Demo B', '#71717a', 45);
  select array_agg(id order by created_at, display_name) into v_emp from public.employees where tenant_id = v_tenant;

  -- Servicios
  insert into public.services (tenant_id, name, description, duration_min, price, sort_order) values
    (v_tenant, 'Corte clásico', 'Corte a tijera o máquina con terminación a navaja.', 40, 9000, 1),
    (v_tenant, 'Barba', 'Perfilado y afeitado con toalla caliente.', 30, 6000, 2),
    (v_tenant, 'Corte + barba', 'Servicio completo.', 60, 13500, 3),
    (v_tenant, 'Perfilado de cejas', null, 15, 4500, 4),
    (v_tenant, 'Corte infantil', 'Hasta 12 años.', 30, 7000, 5);
  select array_agg(id order by sort_order) into v_srv from public.services where tenant_id = v_tenant;

  insert into public.employee_services (tenant_id, employee_id, service_id)
  select v_tenant, e, s from unnest(v_emp) e cross join unnest(v_srv) s;

  -- Horario: martes a sábado 10–20 con descanso 14–15
  insert into public.working_hours (tenant_id, employee_id, weekday, start_time, end_time)
  select v_tenant, e, d, '10:00', '20:00' from unnest(v_emp) e cross join generate_series(2, 6) d;
  insert into public.breaks (tenant_id, employee_id, weekday, start_time, end_time, label)
  select v_tenant, e, d, '14:00', '15:00', 'Almuerzo' from unnest(v_emp) e cross join generate_series(2, 6) d;

  -- Clientes ficticios (teléfonos de la serie 0000, inexistentes)
  for i in 1..36 loop
    insert into public.customers (tenant_id, full_name, phone, source, marketing_consent, marketing_consent_at, consent_source, created_at)
    values (v_tenant,
            v_first[1 + (i % array_length(v_first, 1))] || ' ' || v_last[1 + ((i * 7) % array_length(v_last, 1))],
            '+54911000' || lpad((10000 + i)::text, 5, '0'),
            case when i % 3 = 0 then 'online' else 'staff' end,
            i % 2 = 0, case when i % 2 = 0 then now() end, case when i % 2 = 0 then 'in_person' end,
            now() - make_interval(days => (i * 37) % 75));
  end loop;
  select array_agg(id) into v_cust from public.customers where tenant_id = v_tenant;

  -- Turnos: 45 días hacia atrás y 7 hacia adelante, en franjas fijas sin superposición.
  v_today := (now() at time zone v_tz)::date;
  for v_day in select generate_series(v_today - 45, v_today + 7, interval '1 day')::date loop
    continue when extract(dow from v_day) not between 2 and 6;
    for v_e in 1..array_length(v_emp, 1) loop
      foreach v_hour in array array[10, 11, 12, 13, 15, 16, 17, 18, 19] loop
        continue when random() < 0.3;
        v_s := 1 + floor(random() * 5)::int;
        if v_srv_min[v_s] > 60 then v_s := 1; end if;
        v_start := ((v_day + make_time(v_hour, 0, 0))::timestamp at time zone v_tz);
        v_c := v_cust[1 + floor(random() * array_length(v_cust, 1))::int];
        if v_start > now() then
          v_status := 'confirmed';
        else
          v_status := case
            when random() < 0.07 then 'cancelled'
            when random() < 0.05 then 'no_show'
            else 'completed' end;
        end if;
        insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at, ends_at, status, source, price, created_at)
        values (v_tenant, v_c, v_emp[v_e], v_srv[v_s], v_start, v_start + make_interval(mins => v_srv_min[v_s]),
                v_status, (case when random() < 0.5 then 'online' else 'staff' end)::public.appointment_source,
                v_srv_price[v_s], least(v_start, now()) - interval '2 days')
        returning id into v_appt;

        if v_status = 'completed' then
          v_method := (array['cash','debit_card','mercado_pago','bank_transfer']::public.payment_method[])[1 + floor(random() * 4)::int];
          insert into public.payments (tenant_id, appointment_id, customer_id, employee_id, kind, method, amount, paid_at, note)
          values (v_tenant, v_appt, v_c, v_emp[v_e], 'service', v_method, v_srv_price[v_s], v_start + make_interval(mins => v_srv_min[v_s]), 'Demo');
          if random() < 0.25 then
            insert into public.payments (tenant_id, appointment_id, customer_id, employee_id, kind, method, amount, paid_at, note)
            values (v_tenant, v_appt, v_c, v_emp[v_e], 'tip', 'cash', 1000, v_start + make_interval(mins => v_srv_min[v_s]), 'Demo');
          end if;
        end if;
      end loop;
    end loop;
  end loop;

  return v_tenant;
end;
$$;

revoke execute on function public.create_demo_tenant() from public, anon;
grant execute on function public.create_demo_tenant() to authenticated;
