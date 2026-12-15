-- =============================================================================
-- BARBER OS — 0005 Auditoría automática de entidades sensibles
-- =============================================================================
do $$
declare
  t text;
begin
  foreach t in array array[
    'tenants', 'memberships', 'invitations', 'plans', 'subscriptions',
    'services', 'employees', 'employee_services', 'working_hours', 'breaks',
    'customers', 'appointments', 'payments'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()',
      t || '_audit', t
    );
  end loop;
end $$;
