-- =============================================================================
-- BARBER OS — 0004 Row Level Security y privilegios
-- =============================================================================
-- Regla general: sin política = sin acceso. Las altas de tenants, membresías e
-- invitaciones pasan SOLO por funciones (create_tenant, accept_invitation…).
-- anon no tiene acceso a tablas, salvo el catálogo público de planes.
-- =============================================================================

do $$
declare
  t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- Privilegios base (Supabase concede todo por defecto; lo acotamos).
revoke all on all tables in schema public from anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant select on public.plans to anon;
-- Las tablas de catálogo y auditoría no se escriben desde la aplicación.
revoke insert, update, delete on public.roles, public.permissions, public.role_permissions,
  public.audit_logs, public.appointment_events, public.platform_admins from authenticated;
revoke update, delete on public.payments from authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

-- ---------------------------------------------------------------------------
-- Catálogo de roles y permisos: lectura para usuarios autenticados.
-- ---------------------------------------------------------------------------
create policy roles_read on public.roles for select to authenticated using (true);
create policy permissions_read on public.permissions for select to authenticated using (true);
create policy role_permissions_read on public.role_permissions for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Perfiles: el propio, y los de compañeros de barbería.
-- ---------------------------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated using (
  id = (select auth.uid())
  or exists (
    select 1 from public.memberships mine
    join public.memberships theirs on theirs.tenant_id = mine.tenant_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = profiles.id
  )
);
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Tenants
-- ---------------------------------------------------------------------------
create policy tenants_select on public.tenants for select to authenticated
  using (public.is_member(id) or public.is_platform_admin());
create policy tenants_update on public.tenants for update to authenticated
  using (public.has_permission(id, 'tenant:update'))
  with check (public.has_permission(id, 'tenant:update'));

-- ---------------------------------------------------------------------------
-- Membresías e invitaciones (escritura solo vía funciones)
-- ---------------------------------------------------------------------------
create policy memberships_select on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or public.is_member(tenant_id));

create policy invitations_select on public.invitations for select to authenticated
  using (public.has_permission(tenant_id, 'members:manage'));

create policy platform_admins_select on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Auditoría y notificaciones
-- ---------------------------------------------------------------------------
create policy audit_logs_select on public.audit_logs for select to authenticated
  using ((tenant_id is not null and public.has_permission(tenant_id, 'audit:view')) or public.is_platform_admin());

create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and public.is_member(tenant_id));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Planes y suscripciones (solo la plataforma escribe)
-- ---------------------------------------------------------------------------
create policy plans_select_public on public.plans for select to anon using (active);
create policy plans_select on public.plans for select to authenticated
  using (active or public.is_platform_admin());
create policy plans_insert on public.plans for insert to authenticated with check (public.is_platform_admin());
create policy plans_update on public.plans for update to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy subscriptions_select on public.subscriptions for select to authenticated
  using (public.has_permission(tenant_id, 'billing:view') or public.is_platform_admin());
create policy subscriptions_update on public.subscriptions for update to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- Servicios, equipo y horarios: lectura para todo el equipo.
-- ---------------------------------------------------------------------------
create policy services_select on public.services for select to authenticated using (public.is_member(tenant_id));
create policy services_insert on public.services for insert to authenticated with check (public.has_permission(tenant_id, 'services:manage'));
create policy services_update on public.services for update to authenticated
  using (public.has_permission(tenant_id, 'services:manage')) with check (public.has_permission(tenant_id, 'services:manage'));

create policy employees_select on public.employees for select to authenticated using (public.is_member(tenant_id));
create policy employees_insert on public.employees for insert to authenticated with check (public.has_permission(tenant_id, 'employees:manage'));
create policy employees_update on public.employees for update to authenticated
  using (public.has_permission(tenant_id, 'employees:manage')) with check (public.has_permission(tenant_id, 'employees:manage'));

create policy employee_services_select on public.employee_services for select to authenticated using (public.is_member(tenant_id));
create policy employee_services_write on public.employee_services for all to authenticated
  using (public.has_permission(tenant_id, 'employees:manage')) with check (public.has_permission(tenant_id, 'employees:manage'));

create policy working_hours_select on public.working_hours for select to authenticated using (public.is_member(tenant_id));
create policy working_hours_write on public.working_hours for all to authenticated
  using (public.has_permission(tenant_id, 'schedule:manage')) with check (public.has_permission(tenant_id, 'schedule:manage'));

create policy breaks_select on public.breaks for select to authenticated using (public.is_member(tenant_id));
create policy breaks_write on public.breaks for all to authenticated
  using (public.has_permission(tenant_id, 'schedule:manage')) with check (public.has_permission(tenant_id, 'schedule:manage'));

-- ---------------------------------------------------------------------------
-- Turnos: agenda completa o solo la propia según el rol.
-- ---------------------------------------------------------------------------
create or replace function public.is_own_employee(p_tenant uuid, p_employee uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.employees e
    where e.id = p_employee and e.tenant_id = p_tenant and e.user_id = (select auth.uid())
  );
$$;
grant execute on function public.is_own_employee(uuid, uuid) to authenticated;

create policy appointments_select on public.appointments for select to authenticated using (
  public.has_permission(tenant_id, 'appointments:view_all')
  or (public.has_permission(tenant_id, 'appointments:view_own') and public.is_own_employee(tenant_id, employee_id))
);
create policy appointments_insert on public.appointments for insert to authenticated with check (
  public.has_permission(tenant_id, 'appointments:manage_all')
  or (public.has_permission(tenant_id, 'appointments:manage_own') and public.is_own_employee(tenant_id, employee_id))
);
create policy appointments_update on public.appointments for update to authenticated
  using (
    public.has_permission(tenant_id, 'appointments:manage_all')
    or (public.has_permission(tenant_id, 'appointments:manage_own') and public.is_own_employee(tenant_id, employee_id))
  )
  with check (
    public.has_permission(tenant_id, 'appointments:manage_all')
    or (public.has_permission(tenant_id, 'appointments:manage_own') and public.is_own_employee(tenant_id, employee_id))
  );

create policy appointment_events_select on public.appointment_events for select to authenticated using (
  exists (select 1 from public.appointments a where a.id = appointment_events.appointment_id)
);

-- ---------------------------------------------------------------------------
-- Clientes: todos (recepción/gestión) o solo los propios (barbero).
-- ---------------------------------------------------------------------------
create or replace function public.is_own_customer(p_tenant uuid, p_customer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.appointments a
    join public.employees e on e.id = a.employee_id and e.tenant_id = a.tenant_id
    where a.tenant_id = p_tenant and a.customer_id = p_customer and e.user_id = (select auth.uid())
  );
$$;
grant execute on function public.is_own_customer(uuid, uuid) to authenticated;

create policy customers_select on public.customers for select to authenticated using (
  public.has_permission(tenant_id, 'customers:view')
  or (public.has_permission(tenant_id, 'customers:view_own') and public.is_own_customer(tenant_id, id))
);
create policy customers_insert on public.customers for insert to authenticated with check (public.has_permission(tenant_id, 'customers:manage'));
create policy customers_update on public.customers for update to authenticated
  using (public.has_permission(tenant_id, 'customers:manage')) with check (public.has_permission(tenant_id, 'customers:manage'));

-- ---------------------------------------------------------------------------
-- Cobros: inserción con permiso; lectura con finanzas o los cargados por uno.
-- ---------------------------------------------------------------------------
create policy payments_select on public.payments for select to authenticated using (
  public.has_permission(tenant_id, 'finance:view')
  or (created_by = (select auth.uid()) and public.is_member(tenant_id))
);
create policy payments_insert on public.payments for insert to authenticated with check (
  public.has_permission(tenant_id, 'payments:create')
  and created_by = (select auth.uid())
  and reverses_payment_id is null
);
