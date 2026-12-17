-- =============================================================================
-- KIOSKO NEXUS — 0007 Centro de notificaciones
-- =============================================================================
-- Las alertas se calculan en la base a partir de datos reales y se resuelven
-- solas cuando la condición desaparece (p. ej. al reponer stock).
-- =============================================================================

alter table public.organizations
  add column notify_kinds text[] not null default array['low_stock', 'out_of_stock', 'expiring', 'expired', 'cash_difference', 'overdue_credit', 'high_expense', 'no_movement'],
  add column notifications_refreshed_at timestamptz;

create table public.notifications (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  kind         text not null check (kind in ('low_stock', 'out_of_stock', 'expiring', 'expired', 'cash_difference', 'overdue_credit', 'high_expense', 'no_movement')),
  severity     text not null check (severity in ('critical', 'warning', 'info')),
  title        text not null,
  body         text,
  entity_type  text,
  entity_id    uuid,
  dedupe_key   text not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  read_at      timestamptz,
  resolved_at  timestamptz
);
create unique index notifications_open_unique on public.notifications (org_id, dedupe_key) where resolved_at is null;
create index notifications_org_open_idx on public.notifications (org_id, created_at desc) where resolved_at is null;

create or replace function public.refresh_notifications(p_org uuid, p_force boolean default false)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_o      public.organizations;
  v_today  date;
  v_open   integer;
begin
  if not public.is_org_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_o from public.organizations where id = p_org for update;
  if not p_force and v_o.notifications_refreshed_at is not null and v_o.notifications_refreshed_at > now() - interval '60 seconds' then
    select count(*) into v_open from public.notifications where org_id = p_org and resolved_at is null;
    return v_open;
  end if;
  v_today := public.org_local_date(p_org, now());

  create temp table if not exists _kn_current (
    kind text, severity text, title text, body text, entity_type text, entity_id uuid, dedupe_key text
  ) on commit drop;
  truncate _kn_current;

  -- Stock agotado / bajo
  insert into _kn_current
  select case when p.stock <= 0 then 'out_of_stock' else 'low_stock' end,
         case when p.stock <= 0 then 'critical' else 'warning' end,
         case when p.stock <= 0 then 'Sin stock: ' || p.name else 'Stock bajo: ' || p.name end,
         format('Quedan %s (mínimo %s).', trim(to_char(p.stock, 'FM999999990.###')), trim(to_char(p.min_stock, 'FM999999990.###'))),
         'product', p.id,
         case when p.stock <= 0 then 'out_of_stock:' else 'low_stock:' end || p.id
  from public.products p
  where p.org_id = p_org and p.active and p.min_stock > 0 and p.stock <= p.min_stock;

  -- Vencimientos (lotes con mercadería)
  insert into _kn_current
  select case when l.expires_on < v_today then 'expired' else 'expiring' end,
         case when l.expires_on < v_today then 'critical' when l.expires_on <= v_today + 3 then 'warning' else 'info' end,
         case when l.expires_on < v_today then 'Vencido: ' else 'Por vencer: ' end || p.name,
         format('%s unidades, vence el %s.', trim(to_char(l.quantity_remaining, 'FM999999990.###')), to_char(l.expires_on, 'DD/MM/YYYY')),
         'product', p.id,
         'lot:' || l.id || ':' || case when l.expires_on < v_today then 'expired' else 'expiring' end
  from public.product_lots l join public.products p on p.id = l.product_id
  where l.org_id = p_org and l.quantity_remaining > 0 and l.expires_on is not null
    and l.expires_on <= v_today + v_o.expiry_warning_days;

  -- Diferencias de caja (cierres de los últimos 7 días fuera de la tolerancia)
  insert into _kn_current
  select 'cash_difference', case when abs(s.difference) > greatest(v_o.cash_diff_tolerance * 5, 1000) then 'critical' else 'warning' end,
         format('Diferencia en el cierre de caja #%s', s.number),
         format('%s %s en el arqueo.', case when s.difference < 0 then 'Faltante de' else 'Sobrante de' end, abs(s.difference)),
         'cash_session', s.id, 'cash_diff:' || s.id
  from public.cash_sessions s
  where s.org_id = p_org and s.status = 'closed' and s.closed_at > now() - interval '7 days'
    and abs(s.difference) > v_o.cash_diff_tolerance;

  -- Fiados vencidos (deuda con ventas fiadas cuyo vencimiento ya pasó)
  insert into _kn_current
  select 'overdue_credit', 'warning', 'Fiado vencido: ' || c.name,
         format('Debe %s. Venció el %s.', c.balance, to_char(min(m.due_on), 'DD/MM/YYYY')),
         'customer', c.id, 'overdue:' || c.id
  from public.customers c join public.customer_movements m on m.customer_id = c.id and m.type = 'sale'
  where c.org_id = p_org and c.balance > 0 and m.due_on < v_today
  group by c.id, c.name, c.balance;

  -- Gastos elevados (egresos de hoy por encima del umbral configurado)
  if v_o.expense_alert_amount is not null then
    insert into _kn_current
    select 'high_expense', 'warning', 'Gasto elevado registrado',
           format('%s: %s', coalesce(f.description, 'Egreso'), f.amount),
           'finance_movement', f.id, 'expense:' || f.id
    from public.finance_movements f
    where f.org_id = p_org and f.kind = 'expense' and f.amount >= v_o.expense_alert_amount
      and f.voided_at is null and f.occurred_on >= v_today - 2;
  end if;

  -- Productos con stock y sin ventas en el período configurado
  insert into _kn_current
  select 'no_movement', 'info', 'Sin ventas: ' || p.name,
         format('No se vende hace más de %s días y tiene %s en stock.', v_o.no_movement_days, trim(to_char(p.stock, 'FM999999990.###'))),
         'product', p.id, 'no_movement:' || p.id
  from public.products p
  where p.org_id = p_org and p.active and p.stock > 0 and p.created_at < now() - make_interval(days => v_o.no_movement_days)
    and not exists (
      select 1 from public.stock_movements m
      where m.product_id = p.id and m.type = 'sale' and m.created_at > now() - make_interval(days => v_o.no_movement_days)
    );

  delete from _kn_current where kind <> all (v_o.notify_kinds);

  -- Resolver las que ya no aplican; actualizar y crear las vigentes
  update public.notifications n set resolved_at = now()
  where n.org_id = p_org and n.resolved_at is null
    and not exists (select 1 from _kn_current c where c.dedupe_key = n.dedupe_key);

  update public.notifications n set title = c.title, body = c.body, severity = c.severity, updated_at = now()
  from _kn_current c
  where n.org_id = p_org and n.resolved_at is null and n.dedupe_key = c.dedupe_key
    and (n.title, n.body, n.severity) is distinct from (c.title, c.body, c.severity);

  insert into public.notifications (org_id, kind, severity, title, body, entity_type, entity_id, dedupe_key)
  select p_org, c.kind, c.severity, c.title, c.body, c.entity_type, c.entity_id, c.dedupe_key
  from _kn_current c
  where not exists (select 1 from public.notifications n where n.org_id = p_org and n.resolved_at is null and n.dedupe_key = c.dedupe_key);

  update public.organizations set notifications_refreshed_at = now() where id = p_org;
  select count(*) into v_open from public.notifications where org_id = p_org and resolved_at is null;
  return v_open;
end;
$$;

create or replace function public.mark_notifications_read(p_org uuid, p_ids uuid[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_org_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.notifications set read_at = now()
  where org_id = p_org and read_at is null and (p_ids is null or id = any (p_ids));
end;
$$;
