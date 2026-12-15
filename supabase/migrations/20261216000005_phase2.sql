-- ═══════════════════════════════════════════════════════════════════════════
-- NEXUS REPAIR — Fase 2: soporte de las pantallas de operación
--   * Firma del cliente en la recepción (imagen en Storage, ruta validada).
--   * Rutas de fotos atadas al negocio.
--   * Búsquedas de clientes y órdenes (con RLS del usuario).
--   * Resumen del panel principal.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- Firma de recepción
-- ---------------------------------------------------------------------------
alter table public.repair_orders
  add column intake_signature_path text check (char_length(intake_signature_path) <= 300),
  add column intake_signed_at timestamptz;

/** Las fotos solo pueden apuntar a archivos de la carpeta del propio negocio y de la orden. */
alter table public.repair_photos
  add constraint repair_photos_path_scope
  check (storage_path like tenant_id::text || '/repairs/' || repair_order_id::text || '/%');

/**
 * Registra la firma del cliente sobre las condiciones de recepción.
 * La imagen ya fue subida a Storage (las políticas del bucket validan el
 * negocio); acá se valida que la ruta pertenezca a esta orden.
 */
create or replace function public.set_repair_signature(p_order uuid, p_path text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_o public.repair_orders%rowtype;
begin
  select * into v_o from public.repair_orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_o.tenant_id, 'repairs:write');
  if v_o.status in ('delivered', 'canceled') then raise exception 'repair_locked'; end if;
  if p_path is null or p_path not like v_o.tenant_id::text || '/repairs/' || p_order::text || '/signature-%.png' then
    raise exception 'invalid_reference';
  end if;
  update public.repair_orders
     set intake_signature_path = p_path, intake_signed_at = now(), customer_accepted_at = coalesce(customer_accepted_at, now())
   where id = p_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- Stock bajo (columna calculada para filtrar: PostgREST no compara dos columnas)
-- ---------------------------------------------------------------------------
alter table public.products
  add column low_stock boolean generated always as (min_stock > 0 and stock <= min_stock) stored;

-- ---------------------------------------------------------------------------
-- Búsquedas (SECURITY INVOKER: corren con el RLS del usuario)
-- ---------------------------------------------------------------------------

/** Clientes por nombre, teléfono (en cualquier formato) o correo, con total para paginar. */
create or replace function public.search_customers(
  p_tenant uuid, p_query text default null, p_segment text default null, p_archived boolean default false,
  p_limit integer default 25, p_offset integer default 0
)
returns table (
  id uuid, full_name text, phone text, email text, segment text, contact_preference text, marketing_consent boolean,
  tags text[], archived_at timestamptz, created_at timestamptz, repairs_count bigint, last_repair_at timestamptz, total_count bigint
)
language sql stable security invoker set search_path = '' as $$
  with q as (
    select nullif(public.search_text(trim(coalesce(p_query, ''))), '') as text,
           nullif(regexp_replace(coalesce(p_query, ''), '\D', '', 'g'), '') as digits
  ), base as (
    select c.* from public.customers c, q
    where c.tenant_id = p_tenant
      and (case when p_archived then c.archived_at is not null else c.archived_at is null end)
      and (p_segment is null or c.segment = p_segment)
      and (q.text is null
           or c.search like '%' || q.text || '%'
           or (char_length(q.digits) >= 4 and c.phone_normalized like '%' || coalesce(public.normalize_phone(q.digits), q.digits) || '%'))
  )
  select b.id, b.full_name, b.phone, b.email, b.segment, b.contact_preference, b.marketing_consent, b.tags, b.archived_at, b.created_at,
         (select count(*) from public.repair_orders o where o.customer_id = b.id),
         (select max(o.received_at) from public.repair_orders o where o.customer_id = b.id),
         count(*) over ()
  from base b
  order by b.full_name
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
$$;

/** Órdenes por número, cliente, teléfono, equipo o IMEI. p_status 'open' = no cerradas; 'overdue' = vencidas sin estar listas. */
create or replace function public.search_repair_orders(
  p_tenant uuid, p_query text default null, p_status text default null, p_technician uuid default null,
  p_limit integer default 25, p_offset integer default 0
)
returns table (
  id uuid, order_number text, status text, received_at timestamptz, estimated_delivery_at timestamptz, delivered_at timestamptz,
  reported_issue text, quoted_price numeric, final_price numeric, amount_paid numeric, technician_id uuid,
  customer_id uuid, customer_name text, customer_phone text, device_brand text, device_model text, total_count bigint
)
language sql stable security invoker set search_path = '' as $$
  with q as (
    select nullif(public.search_text(trim(coalesce(p_query, ''))), '') as text,
           nullif(regexp_replace(coalesce(p_query, ''), '\D', '', 'g'), '') as digits
  )
  select o.id, o.order_number, o.status, o.received_at, o.estimated_delivery_at, o.delivered_at, o.reported_issue,
         o.quoted_price, o.final_price, o.amount_paid, o.technician_id,
         c.id, c.full_name, c.phone, d.brand, d.model, count(*) over ()
  from public.repair_orders o
  join public.customers c on c.id = o.customer_id
  join public.devices d on d.id = o.device_id
  cross join q
  where o.tenant_id = p_tenant
    and (p_status is null
         or (p_status = 'open' and o.status not in ('delivered', 'canceled'))
         or (p_status = 'overdue' and o.status not in ('ready', 'delivered', 'canceled') and o.estimated_delivery_at < now())
         or o.status = p_status)
    and (p_technician is null or o.technician_id = p_technician)
    and (q.text is null
         or public.search_text(o.order_number) like '%' || q.text || '%'
         or c.search like '%' || q.text || '%'
         or public.search_text(d.brand || ' ' || d.model) like '%' || q.text || '%'
         or (char_length(q.digits) >= 4 and (
              c.phone_normalized like '%' || coalesce(public.normalize_phone(q.digits), q.digits) || '%'
              or d.imei like '%' || q.digits || '%')))
  order by o.received_at desc
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
$$;

-- ---------------------------------------------------------------------------
-- Política de garantía por defecto (una sola por negocio: índice único parcial)
-- ---------------------------------------------------------------------------
create or replace function public.set_default_warranty_policy(p_policy uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.warranty_policies where id = p_policy and is_active;
  if v_tenant is null then raise exception 'not_found'; end if;
  perform public.assert_can(v_tenant, 'settings:manage');
  update public.warranty_policies set is_default = false where tenant_id = v_tenant and is_default and id <> p_policy;
  update public.warranty_policies set is_default = true where id = p_policy;
end;
$$;

-- ---------------------------------------------------------------------------
-- Panel principal
-- Las cifras de dinero solo se devuelven a quien tiene 'finance:read'.
-- Los días y meses se calculan en la zona horaria del negocio.
-- ---------------------------------------------------------------------------
create or replace function public.dashboard_summary(p_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz text;
  v_today timestamptz;
  v_month timestamptz;
  v_result jsonb;
  v_finance jsonb := null;
begin
  if not public.has_permission(p_tenant, 'dashboard:read') then raise exception 'forbidden' using errcode = '42501'; end if;
  select timezone into v_tz from public.tenants where id = p_tenant;
  v_today := date_trunc('day', now() at time zone v_tz) at time zone v_tz;
  v_month := date_trunc('month', now() at time zone v_tz) at time zone v_tz;

  select jsonb_build_object(
    'open', count(*) filter (where status not in ('delivered', 'canceled')),
    'by_status', coalesce((
      select jsonb_object_agg(status, n) from (
        select status, count(*) n from public.repair_orders
        where tenant_id = p_tenant and status not in ('delivered', 'canceled') group by status
      ) s), '{}'::jsonb),
    'ready', count(*) filter (where status = 'ready'),
    'overdue', count(*) filter (where status not in ('ready', 'delivered', 'canceled') and estimated_delivery_at < now()),
    'received_today', count(*) filter (where received_at >= v_today),
    'delivered_today', count(*) filter (where delivered_at >= v_today),
    'received_month', count(*) filter (where received_at >= v_month),
    'delivered_month', count(*) filter (where delivered_at >= v_month)
  ) into v_result
  from public.repair_orders where tenant_id = p_tenant;

  v_result := v_result || jsonb_build_object(
    'low_stock', (select count(*) from public.products where tenant_id = p_tenant and is_active and low_stock),
    'warranties_expiring', (select count(*) from public.warranties where tenant_id = p_tenant and status <> 'voided'
                              and ends_at between now() and now() + interval '7 days'),
    'open_claims', (select count(*) from public.warranty_claims where tenant_id = p_tenant and status = 'open'),
    'customers', (select count(*) from public.customers where tenant_id = p_tenant and archived_at is null),
    'new_customers_month', (select count(*) from public.customers where tenant_id = p_tenant and created_at >= v_month)
  );

  if public.has_permission(p_tenant, 'finance:read') then
    v_finance := public.finance_summary(p_tenant, v_month, now()) || jsonb_build_object(
      'collected_today', (select coalesce(sum(amount), 0) from public.payments
                          where tenant_id = p_tenant and voided_at is null and paid_at >= v_today)
    );
  end if;

  return v_result || jsonb_build_object('finance', v_finance, 'timezone', v_tz, 'month_start', v_month);
end;
$$;

-- ---------------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------------
revoke all on function
  public.set_default_warranty_policy(uuid),
  public.set_repair_signature(uuid, text),
  public.search_customers(uuid, text, text, boolean, integer, integer),
  public.search_repair_orders(uuid, text, text, uuid, integer, integer),
  public.dashboard_summary(uuid)
from public, anon, authenticated;

grant execute on function
  public.set_default_warranty_policy(uuid),
  public.set_repair_signature(uuid, text),
  public.search_customers(uuid, text, text, boolean, integer, integer),
  public.search_repair_orders(uuid, text, text, uuid, integer, integer),
  public.dashboard_summary(uuid)
to authenticated;
