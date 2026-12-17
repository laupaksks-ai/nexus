-- =============================================================================
-- KIOSKO NEXUS — 0008 Alta de comercios, Row Level Security y privilegios
-- =============================================================================

-- ---------------------------------------------------------------------------
-- RPC: crear un comercio con su configuración inicial
-- ---------------------------------------------------------------------------
create or replace function public.create_organization(p_name text, p_slug text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_org  uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if (select count(*) from public.organizations where created_by = v_user) >= 5 then
    raise exception 'org_limit' using errcode = 'P0001';
  end if;

  insert into public.organizations (name, slug, created_by)
  values (btrim(p_name), lower(btrim(p_slug)), v_user)
  returning id into v_org;

  insert into public.memberships (org_id, user_id, role) values (v_org, v_user, 'admin');

  insert into public.role_permissions (org_id, role, permission)
  select v_org, d.role, d.permission from public.default_role_permissions() d;

  insert into public.payment_methods (org_id, name, kind, sort_order) values
    (v_org, 'Efectivo', 'cash', 1),
    (v_org, 'Transferencia', 'transfer', 2),
    (v_org, 'Tarjeta de débito', 'card', 3),
    (v_org, 'Tarjeta de crédito', 'card', 4),
    (v_org, 'Billetera virtual / QR', 'other', 5),
    (v_org, 'Fiado (cuenta corriente)', 'account', 6);

  insert into public.finance_categories (org_id, kind, name, system_key) values
    (v_org, 'income', 'Ventas', 'sales'),
    (v_org, 'income', 'Cobros de fiados', 'credit_collection'),
    (v_org, 'income', 'Otros ingresos', 'other_income'),
    (v_org, 'income', 'Ingresos extraordinarios', 'extraordinary_income'),
    (v_org, 'expense', 'Compras de mercadería', 'purchases'),
    (v_org, 'expense', 'Servicios', 'services'),
    (v_org, 'expense', 'Alquiler', 'rent'),
    (v_org, 'expense', 'Gastos operativos', 'operating'),
    (v_org, 'expense', 'Transporte', 'transport'),
    (v_org, 'expense', 'Sueldos', 'salaries'),
    (v_org, 'expense', 'Impuestos y tasas', 'taxes'),
    (v_org, 'expense', 'Otros gastos', 'other_expense');

  insert into public.categories (org_id, name, color) values
    (v_org, 'Golosinas', '#e76624'),
    (v_org, 'Bebidas', '#338ced'),
    (v_org, 'Cigarrillos', '#8b8b8b'),
    (v_org, 'Almacén', '#c9a227'),
    (v_org, 'Lácteos y frescos', '#4fb3d9'),
    (v_org, 'Panificados', '#b5835a'),
    (v_org, 'Limpieza e higiene', '#7c6cf0'),
    (v_org, 'Varios', '#00a888');

  insert into public.cash_registers (org_id, name) values (v_org, 'Caja principal');

  return v_org;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles             enable row level security;
alter table public.organizations        enable row level security;
alter table public.memberships          enable row level security;
alter table public.permissions          enable row level security;
alter table public.role_permissions     enable row level security;
alter table public.org_counters         enable row level security;
alter table public.invitations          enable row level security;
alter table public.audit_logs           enable row level security;
alter table public.categories           enable row level security;
alter table public.suppliers            enable row level security;
alter table public.payment_methods      enable row level security;
alter table public.products             enable row level security;
alter table public.product_suppliers    enable row level security;
alter table public.product_lots         enable row level security;
alter table public.stock_movements      enable row level security;
alter table public.finance_categories   enable row level security;
alter table public.cash_registers       enable row level security;
alter table public.cash_sessions        enable row level security;
alter table public.cash_movements       enable row level security;
alter table public.finance_movements    enable row level security;
alter table public.customers            enable row level security;
alter table public.customer_movements   enable row level security;
alter table public.sales                enable row level security;
alter table public.sale_items           enable row level security;
alter table public.sale_payments        enable row level security;
alter table public.purchases            enable row level security;
alter table public.purchase_items       enable row level security;
alter table public.supplier_payments    enable row level security;
alter table public.notifications        enable row level security;

-- Núcleo
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_org_with(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy organizations_read on public.organizations for select to authenticated using (public.is_org_member(id));
create policy organizations_update on public.organizations for update to authenticated
  using (public.has_permission(id, 'settings:manage')) with check (public.has_permission(id, 'settings:manage'));
create policy organizations_delete on public.organizations for delete to authenticated using (public.has_org_role(id, '{admin}'));

create policy memberships_read on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.is_org_member(org_id));
create policy memberships_update on public.memberships for update to authenticated
  using (public.has_org_role(org_id, '{admin}')) with check (public.has_org_role(org_id, '{admin}'));
create policy memberships_delete on public.memberships for delete to authenticated
  using (public.has_org_role(org_id, '{admin}') or user_id = auth.uid());

create policy permissions_read on public.permissions for select to authenticated using (true);

create policy role_permissions_read on public.role_permissions for select to authenticated using (public.is_org_member(org_id));
create policy role_permissions_insert on public.role_permissions for insert to authenticated with check (public.has_org_role(org_id, '{admin}'));
create policy role_permissions_delete on public.role_permissions for delete to authenticated using (public.has_org_role(org_id, '{admin}'));

create policy invitations_read on public.invitations for select to authenticated using (public.has_org_role(org_id, '{admin}'));
create policy invitations_insert on public.invitations for insert to authenticated with check (public.has_org_role(org_id, '{admin}'));
create policy invitations_delete on public.invitations for delete to authenticated using (public.has_org_role(org_id, '{admin}'));

create policy audit_logs_read on public.audit_logs for select to authenticated using (public.has_permission(org_id, 'audit:view'));

-- Catálogo
create policy categories_read on public.categories for select to authenticated using (public.is_org_member(org_id));
create policy categories_insert on public.categories for insert to authenticated with check (public.has_permission(org_id, 'products:manage'));
create policy categories_update on public.categories for update to authenticated
  using (public.has_permission(org_id, 'products:manage')) with check (public.has_permission(org_id, 'products:manage'));
create policy categories_delete on public.categories for delete to authenticated using (public.has_permission(org_id, 'products:manage'));

create policy suppliers_read on public.suppliers for select to authenticated using (public.is_org_member(org_id));
create policy suppliers_insert on public.suppliers for insert to authenticated with check (public.has_permission(org_id, 'suppliers:manage'));
create policy suppliers_update on public.suppliers for update to authenticated
  using (public.has_permission(org_id, 'suppliers:manage')) with check (public.has_permission(org_id, 'suppliers:manage'));
create policy suppliers_delete on public.suppliers for delete to authenticated using (public.has_permission(org_id, 'suppliers:manage'));

create policy payment_methods_read on public.payment_methods for select to authenticated using (public.is_org_member(org_id));
create policy payment_methods_insert on public.payment_methods for insert to authenticated with check (public.has_permission(org_id, 'settings:manage'));
create policy payment_methods_update on public.payment_methods for update to authenticated
  using (public.has_permission(org_id, 'settings:manage')) with check (public.has_permission(org_id, 'settings:manage'));

create policy products_read on public.products for select to authenticated using (public.is_org_member(org_id));
create policy products_insert on public.products for insert to authenticated with check (public.has_permission(org_id, 'products:manage'));
create policy products_update on public.products for update to authenticated
  using (public.has_permission(org_id, 'products:manage')) with check (public.has_permission(org_id, 'products:manage'));
create policy products_delete on public.products for delete to authenticated using (public.has_permission(org_id, 'products:manage'));

create policy product_suppliers_read on public.product_suppliers for select to authenticated using (public.is_org_member(org_id));
create policy product_lots_read on public.product_lots for select to authenticated using (public.is_org_member(org_id));
create policy stock_movements_read on public.stock_movements for select to authenticated using (public.is_org_member(org_id));

-- Finanzas y caja (escritura solo por RPC)
create policy finance_categories_read on public.finance_categories for select to authenticated using (public.is_org_member(org_id));
create policy finance_categories_insert on public.finance_categories for insert to authenticated
  with check (public.has_permission(org_id, 'finance:manage') and system_key is null);
create policy finance_categories_update on public.finance_categories for update to authenticated
  using (public.has_permission(org_id, 'finance:manage')) with check (public.has_permission(org_id, 'finance:manage'));
create policy finance_categories_delete on public.finance_categories for delete to authenticated
  using (public.has_permission(org_id, 'finance:manage') and system_key is null);

create policy cash_registers_read on public.cash_registers for select to authenticated using (public.is_org_member(org_id));
create policy cash_registers_insert on public.cash_registers for insert to authenticated with check (public.has_permission(org_id, 'settings:manage'));
create policy cash_registers_update on public.cash_registers for update to authenticated
  using (public.has_permission(org_id, 'settings:manage')) with check (public.has_permission(org_id, 'settings:manage'));

create policy cash_sessions_read on public.cash_sessions for select to authenticated using (public.is_org_member(org_id));
create policy cash_movements_read on public.cash_movements for select to authenticated
  using (public.has_permission(org_id, 'cash:operate') or public.has_permission(org_id, 'cash:history'));
create policy finance_movements_read on public.finance_movements for select to authenticated using (public.has_permission(org_id, 'finance:view'));

-- Clientes y fiados
create policy customers_read on public.customers for select to authenticated using (public.is_org_member(org_id));
create policy customers_insert on public.customers for insert to authenticated with check (public.has_permission(org_id, 'customers:manage'));
create policy customers_update on public.customers for update to authenticated
  using (public.has_permission(org_id, 'customers:manage')) with check (public.has_permission(org_id, 'customers:manage'));
create policy customer_movements_read on public.customer_movements for select to authenticated using (public.is_org_member(org_id));

-- Ventas: quien no tiene "ver todas" solo ve las propias
create policy sales_read on public.sales for select to authenticated
  using (public.has_permission(org_id, 'sales:view_all') or (created_by = auth.uid() and public.is_org_member(org_id)));
create policy sale_items_read on public.sale_items for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id));
create policy sale_payments_read on public.sale_payments for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id));

-- Compras
create policy purchases_read on public.purchases for select to authenticated
  using (public.has_permission(org_id, 'purchases:manage') or public.has_permission(org_id, 'finance:view'));
create policy purchase_items_read on public.purchase_items for select to authenticated
  using (exists (select 1 from public.purchases p where p.id = purchase_id));
create policy supplier_payments_read on public.supplier_payments for select to authenticated
  using (public.has_permission(org_id, 'purchases:manage') or public.has_permission(org_id, 'finance:view'));

create policy notifications_read on public.notifications for select to authenticated using (public.is_org_member(org_id));

-- ---------------------------------------------------------------------------
-- Privilegios: lo que no se otorga explícitamente no se puede hacer.
-- Las tablas transaccionales son de solo lectura para los usuarios: se
-- escriben exclusivamente con las funciones de negocio (SECURITY DEFINER).
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
revoke select on public.org_counters from authenticated;

grant update (full_name) on public.profiles to authenticated;
grant update (name, legal_name, tax_id, address, phone, timezone, receipt_footer, allow_negative_stock, expiry_warning_days,
              no_movement_days, credit_due_days, expense_alert_amount, cash_diff_tolerance, notify_kinds)
  on public.organizations to authenticated;
grant delete on public.organizations to authenticated;
grant update (role, active), delete on public.memberships to authenticated;
grant insert, delete on public.role_permissions to authenticated;
grant insert (org_id, email, role, invited_by), delete on public.invitations to authenticated;
grant insert, update, delete on public.categories to authenticated;
grant insert, update, delete on public.suppliers to authenticated;
grant insert (org_id, name, kind, active, sort_order), update (name, active, sort_order) on public.payment_methods to authenticated;
-- products.stock no es editable: cambia solo con movimientos de inventario.
grant insert (org_id, code, barcode, name, category_id, brand, description, image_url, unit, cost_price, sale_price, min_stock, supplier_id, tracks_expiry, active),
      update (code, barcode, name, category_id, brand, description, image_url, unit, cost_price, sale_price, min_stock, supplier_id, tracks_expiry, active),
      delete
  on public.products to authenticated;
grant insert (org_id, kind, name), update (name), delete on public.finance_categories to authenticated;
grant insert (org_id, name, active), update (name, active) on public.cash_registers to authenticated;
-- customers.balance no es editable: cambia solo con la cuenta corriente.
grant insert (org_id, name, phone, email, document, address, notes, credit_limit, due_days, active),
      update (name, phone, email, document, address, notes, credit_limit, due_days, active)
  on public.customers to authenticated;

-- Funciones: nadie las ejecuta salvo que se otorgue (las internas quedan privadas).
alter default privileges in schema public revoke execute on functions from public;
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.is_org_member(uuid),
  public.has_org_role(uuid, public.app_role[]),
  public.has_permission(uuid, text),
  public.shares_org_with(uuid),
  public.cash_expected(uuid),
  public.create_organization(text, text),
  public.accept_invitation(uuid),
  public.adjust_stock(uuid, uuid, text, numeric, text, numeric, text, date, uuid),
  public.open_cash_session(uuid, uuid, numeric, text),
  public.register_cash_movement(uuid, uuid, text, numeric, text, uuid),
  public.record_finance_movement(uuid, text, uuid, numeric, uuid, date, text, boolean, uuid),
  public.void_finance_movement(uuid, uuid, text),
  public.close_cash_session(uuid, uuid, numeric, text),
  public.create_sale(uuid, uuid, jsonb, jsonb, numeric, uuid, text, uuid),
  public.cancel_sale(uuid, uuid, text, uuid),
  public.register_customer_payment(uuid, uuid, numeric, uuid, text, uuid, uuid),
  public.create_purchase(uuid, uuid, uuid, jsonb, boolean, boolean, text, date, date, text, numeric, uuid, boolean, uuid),
  public.receive_purchase(uuid, uuid, boolean),
  public.register_supplier_payment(uuid, uuid, numeric, uuid, boolean, text, uuid),
  public.cancel_purchase(uuid, uuid, text),
  public.refresh_notifications(uuid, boolean),
  public.mark_notifications_read(uuid, uuid[])
to authenticated;
