-- =============================================================================
-- BARBER OS — 0009 Fase 2: operaciones atómicas de equipo y agenda.
-- SECURITY INVOKER: corren con los permisos (RLS) de quien las llama; solo
-- agrupan varios cambios en una transacción para no dejar datos a medias.
-- =============================================================================

-- Reemplaza el horario semanal completo (trabajo + descansos) de un barbero.
create or replace function public.set_weekly_schedule(p_employee uuid, p_hours jsonb, p_breaks jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_tenant uuid;
begin
  select tenant_id into v_tenant from public.employees where id = p_employee;
  if v_tenant is null or not public.has_permission(v_tenant, 'schedule:manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.breaks where employee_id = p_employee;
  delete from public.working_hours where employee_id = p_employee;
  insert into public.working_hours (tenant_id, employee_id, weekday, start_time, end_time)
  select v_tenant, p_employee, (h ->> 'weekday')::smallint, (h ->> 'start_time')::time, (h ->> 'end_time')::time
  from jsonb_array_elements(coalesce(p_hours, '[]'::jsonb)) h;
  insert into public.breaks (tenant_id, employee_id, weekday, start_time, end_time, label)
  select v_tenant, p_employee, (b ->> 'weekday')::smallint, (b ->> 'start_time')::time, (b ->> 'end_time')::time, nullif(b ->> 'label', '')
  from jsonb_array_elements(coalesce(p_breaks, '[]'::jsonb)) b;
end;
$$;

-- Reemplaza los servicios que ofrece un barbero.
create or replace function public.set_employee_services(p_employee uuid, p_services uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_tenant uuid;
begin
  select tenant_id into v_tenant from public.employees where id = p_employee;
  if v_tenant is null or not public.has_permission(v_tenant, 'employees:manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.employee_services where employee_id = p_employee and not (service_id = any (coalesce(p_services, '{}')));
  insert into public.employee_services (tenant_id, employee_id, service_id)
  select v_tenant, p_employee, s from unnest(coalesce(p_services, '{}')) s
  on conflict (employee_id, service_id) do nothing;
end;
$$;

-- Cobro rápido de un turno: servicio + propina opcional en una transacción.
-- Respeta RLS de payments (payments:create, created_by = auth.uid()).
create or replace function public.charge_appointment(p_appointment uuid, p_method public.payment_method, p_amount numeric, p_tip numeric default 0, p_note text default null)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_a public.appointments;
begin
  select * into v_a from public.appointments where id = p_appointment;
  if v_a.id is null then raise exception 'appointment_not_found' using errcode = 'P0001'; end if;
  if v_a.status in ('cancelled', 'no_show') then raise exception 'appointment_not_changeable' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount' using errcode = '22023'; end if;
  insert into public.payments (tenant_id, appointment_id, customer_id, employee_id, kind, method, amount, note)
  values (v_a.tenant_id, v_a.id, v_a.customer_id, v_a.employee_id, 'service', p_method, p_amount, nullif(trim(p_note), ''));
  if coalesce(p_tip, 0) > 0 then
    insert into public.payments (tenant_id, appointment_id, customer_id, employee_id, kind, method, amount)
    values (v_a.tenant_id, v_a.id, v_a.customer_id, v_a.employee_id, 'tip', p_method, p_tip);
  end if;
  if v_a.status in ('pending', 'confirmed') then
    update public.appointments set status = 'completed' where id = v_a.id;
  end if;
end;
$$;

revoke execute on function public.set_weekly_schedule(uuid, jsonb, jsonb), public.set_employee_services(uuid, uuid[]),
  public.charge_appointment(uuid, public.payment_method, numeric, numeric, text) from public, anon;
grant execute on function public.set_weekly_schedule(uuid, jsonb, jsonb), public.set_employee_services(uuid, uuid[]),
  public.charge_appointment(uuid, public.payment_method, numeric, numeric, text) to authenticated;
