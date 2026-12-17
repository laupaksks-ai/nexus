-- =============================================================================
-- KIOSKO NEXUS — 0004 Finanzas y caja
-- =============================================================================
-- Dos libros con significado distinto (nunca se mezclan):
--   * finance_movements: ingresos y egresos de DINERO del negocio (criterio de
--     caja). Una venta de contado genera un ingreso por medio de pago; una venta
--     fiada NO es ingreso hasta que se cobra.
--   * cash_movements: el dinero FÍSICO del cajón durante una sesión de caja
--     (apertura, ventas en efectivo, vueltos, retiros, gastos pagados con caja).
--     De acá sale el efectivo esperado en el arqueo.
-- La facturación (ventas) y la ganancia bruta (precio − costo) salen de las
-- tablas de ventas; ninguna cifra considera "ganancia" al total vendido.
-- =============================================================================

create table public.finance_categories (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  kind        text not null check (kind in ('income', 'expense')),
  name        text not null check (char_length(btrim(name)) between 2 and 60),
  system_key  text check (system_key in ('sales', 'credit_collection', 'other_income', 'extraordinary_income',
                                        'purchases', 'services', 'rent', 'operating', 'transport', 'salaries', 'taxes', 'other_expense')),
  created_at  timestamptz not null default now()
);
create unique index finance_categories_org_name_unique on public.finance_categories (org_id, kind, lower(btrim(name)));
create unique index finance_categories_org_system_unique on public.finance_categories (org_id, system_key) where system_key is not null;

create table public.cash_registers (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 40),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index cash_registers_org_name_unique on public.cash_registers (org_id, lower(btrim(name)));

create table public.cash_sessions (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  register_id     uuid not null references public.cash_registers (id),
  number          bigint not null,
  status          text not null default 'open' check (status in ('open', 'closed')),
  opened_by       uuid references auth.users (id) on delete set null,
  opened_at       timestamptz not null default now(),
  opening_amount  numeric(14,2) not null check (opening_amount >= 0),
  opening_notes   text check (char_length(opening_notes) <= 500),
  closed_by       uuid references auth.users (id) on delete set null,
  closed_at       timestamptz,
  expected_cash   numeric(14,2),
  counted_cash    numeric(14,2) check (counted_cash >= 0),
  difference      numeric(14,2),
  closing_notes   text check (char_length(closing_notes) <= 1000),
  summary         jsonb,           -- totales por medio de pago al cierre
  unique (org_id, number),
  check ((status = 'open') = (closed_at is null))
);
-- Una sola sesión abierta por caja.
create unique index cash_sessions_one_open on public.cash_sessions (register_id) where status = 'open';
create index cash_sessions_org_idx on public.cash_sessions (org_id, opened_at desc);

create table public.cash_movements (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references public.organizations (id) on delete cascade,
  session_id      uuid not null references public.cash_sessions (id) on delete cascade,
  type            text not null check (type in ('opening', 'sale', 'sale_cancel', 'income', 'expense', 'withdrawal', 'deposit', 'credit_payment', 'supplier_payment')),
  amount          numeric(14,2) not null,          -- con signo: + entra al cajón, − sale
  description     text check (char_length(description) <= 300),
  reference_type  text check (reference_type in ('sale', 'finance', 'customer_payment', 'supplier_payment')),
  reference_id    uuid,
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  check (type = 'opening' or amount <> 0)
);
create index cash_movements_session_idx on public.cash_movements (session_id, created_at);
create trigger cash_movements_immutable before update or delete on public.cash_movements
  for each row when (pg_trigger_depth() = 0) execute function public.immutable_row();

create table public.finance_movements (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations (id) on delete cascade,
  kind               text not null check (kind in ('income', 'expense')),
  category_id        uuid not null references public.finance_categories (id),
  amount             numeric(14,2) not null check (amount <> 0),   -- negativo solo en reversiones
  payment_method_id  uuid references public.payment_methods (id),
  occurred_on        date not null,
  description        text check (char_length(description) <= 300),
  source             text not null default 'manual' check (source in ('manual', 'sale', 'sale_cancel', 'credit_payment', 'purchase', 'supplier_payment', 'cash', 'reversal')),
  source_id          uuid,
  cash_session_id    uuid references public.cash_sessions (id),
  reverses_id        uuid references public.finance_movements (id),
  voided_at          timestamptz,
  voided_by          uuid references auth.users (id) on delete set null,
  void_reason        text check (char_length(void_reason) <= 300),
  created_by         uuid references auth.users (id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  check (amount > 0 or reverses_id is not null or source = 'sale_cancel')
);
create index finance_movements_org_date_idx on public.finance_movements (org_id, occurred_on desc);
create index finance_movements_source_idx on public.finance_movements (source, source_id);

-- Inmutable salvo para marcar la anulación (una sola vez).
create or replace function public.finance_movements_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    raise exception 'immutable_record' using errcode = 'P0001';
  end if;
  if old.voided_at is not null
     or (to_jsonb(new) - array['voided_at', 'voided_by', 'void_reason']) <> (to_jsonb(old) - array['voided_at', 'voided_by', 'void_reason']) then
    raise exception 'immutable_record' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger finance_movements_guard before update or delete on public.finance_movements
  for each row execute function public.finance_movements_guard();

-- ---------------------------------------------------------------------------
-- Helpers internos
-- ---------------------------------------------------------------------------
create or replace function public.finance_category_id(p_org uuid, p_key text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.finance_categories where org_id = p_org and system_key = p_key;
$$;

create or replace function public.cash_method_id(p_org uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.payment_methods where org_id = p_org and kind = 'cash' order by active desc, sort_order limit 1;
$$;

-- Sesión abierta del comercio (si hay varias cajas, la indicada; si no, la única abierta).
create or replace function public.open_session_for(p_org uuid, p_session uuid default null)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_n  integer;
begin
  if p_session is not null then
    select id into v_id from public.cash_sessions where id = p_session and org_id = p_org and status = 'open';
    if v_id is null then
      raise exception 'cash_closed' using errcode = 'P0001';
    end if;
    return v_id;
  end if;
  select count(*), min(id::text)::uuid into v_n, v_id from public.cash_sessions where org_id = p_org and status = 'open';
  if v_n = 0 then
    raise exception 'cash_closed' using errcode = 'P0001';
  elsif v_n > 1 then
    raise exception 'cash_session_required' using errcode = 'P0001';
  end if;
  return v_id;
end;
$$;

create or replace function public.cash_expected(p_session uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  -- Solo miembros del comercio dueño de la sesión (la función se expone vía RPC).
  select coalesce(sum(m.amount), 0)::numeric(14,2)
  from public.cash_movements m
  where m.session_id = p_session and public.is_org_member(m.org_id);
$$;

-- ---------------------------------------------------------------------------
-- RPC: apertura de caja
-- ---------------------------------------------------------------------------
create or replace function public.open_cash_session(p_org uuid, p_register uuid, p_opening_amount numeric, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     uuid;
  v_number bigint;
begin
  perform public.require_permission(p_org, 'cash:operate');
  if p_opening_amount is null or p_opening_amount < 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  perform 1 from public.cash_registers where id = p_register and org_id = p_org and active for update;
  if not found then
    raise exception 'register_not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.cash_sessions where register_id = p_register and status = 'open') then
    raise exception 'cash_already_open' using errcode = 'P0001';
  end if;

  v_number := public.next_counter(p_org, 'cash_session');
  insert into public.cash_sessions (org_id, register_id, number, opened_by, opening_amount, opening_notes)
  values (p_org, p_register, v_number, auth.uid(), round(p_opening_amount, 2), nullif(btrim(p_notes), ''))
  returning id into v_id;

  insert into public.cash_movements (org_id, session_id, type, amount, description)
  values (p_org, v_id, 'opening', round(p_opening_amount, 2), 'Saldo inicial');

  perform public.log_event(p_org, 'cash.open', 'cash_sessions', v_id::text, format('Apertura de caja #%s con %s', v_number, p_opening_amount));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: movimientos manuales de caja
--   income      ingreso de dinero al cajón que es ingreso del negocio (finanzas)
--   expense     gasto pagado con efectivo del cajón (egreso en finanzas)
--   withdrawal  retiro de efectivo (p. ej. a la caja fuerte o el dueño): solo cajón
--   deposit     refuerzo de cambio: solo cajón
-- ---------------------------------------------------------------------------
create or replace function public.register_cash_movement(
  p_org          uuid,
  p_session      uuid,
  p_type         text,
  p_amount       numeric,
  p_description  text,
  p_category     uuid default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session   uuid;
  v_id        bigint;
  v_fin       uuid;
  v_cat       uuid;
  v_cat_kind  text;
  v_today     date := public.org_local_date(p_org, now());
begin
  perform public.require_permission(p_org, 'cash:operate');
  if p_type not in ('income', 'expense', 'withdrawal', 'deposit') then
    raise exception 'invalid_movement_type' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_description, ''))) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;

  select id into v_session from public.cash_sessions where id = p_session and org_id = p_org and status = 'open' for update;
  if v_session is null then
    raise exception 'cash_closed' using errcode = 'P0001';
  end if;

  if p_type in ('withdrawal', 'expense') and public.cash_expected(v_session) < p_amount then
    raise exception 'insufficient_cash' using errcode = 'P0001';
  end if;

  if p_type in ('income', 'expense') then
    if p_category is not null then
      select id, kind into v_cat, v_cat_kind from public.finance_categories where id = p_category and org_id = p_org;
      if v_cat is null or v_cat_kind <> p_type then
        raise exception 'invalid_category' using errcode = 'P0001';
      end if;
    else
      v_cat := public.finance_category_id(p_org, case when p_type = 'income' then 'other_income' else 'other_expense' end);
    end if;
    insert into public.finance_movements (org_id, kind, category_id, amount, payment_method_id, occurred_on, description, source, cash_session_id)
    values (p_org, p_type, v_cat, round(p_amount, 2), public.cash_method_id(p_org), v_today, btrim(p_description), 'cash', v_session)
    returning id into v_fin;
  end if;

  insert into public.cash_movements (org_id, session_id, type, amount, description, reference_type, reference_id)
  values (p_org, v_session, p_type,
          case when p_type in ('income', 'deposit') then round(p_amount, 2) else -round(p_amount, 2) end,
          btrim(p_description), case when v_fin is not null then 'finance' end, v_fin)
  returning id into v_id;

  perform public.log_event(p_org, 'cash.' || p_type, 'cash_sessions', v_session::text, format('%s: %s', btrim(p_description), p_amount));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: ingresos y egresos manuales (finanzas)
-- Si se pagan/cobran en efectivo desde la caja abierta (p_from_cash), también
-- mueven el cajón para que el arqueo cierre.
-- ---------------------------------------------------------------------------
create or replace function public.record_finance_movement(
  p_org          uuid,
  p_kind         text,
  p_category     uuid,
  p_amount       numeric,
  p_method       uuid,
  p_occurred_on  date,
  p_description  text,
  p_from_cash    boolean default false,
  p_session      uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id        uuid;
  v_cat_kind  text;
  v_method    public.payment_methods;
  v_session   uuid;
begin
  perform public.require_permission(p_org, 'finance:manage');
  if p_kind not in ('income', 'expense') then
    raise exception 'invalid_movement_type' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  select kind into v_cat_kind from public.finance_categories where id = p_category and org_id = p_org;
  if v_cat_kind is null or v_cat_kind <> p_kind then
    raise exception 'invalid_category' using errcode = 'P0001';
  end if;
  if p_method is not null then
    select * into v_method from public.payment_methods where id = p_method and org_id = p_org;
    if not found or v_method.kind = 'account' then
      raise exception 'invalid_payment_method' using errcode = 'P0001';
    end if;
  end if;
  if p_occurred_on is null or p_occurred_on > public.org_local_date(p_org, now()) + 1 then
    raise exception 'invalid_date' using errcode = 'P0001';
  end if;

  if p_from_cash then
    if v_method.kind is distinct from 'cash' then
      raise exception 'invalid_payment_method' using errcode = 'P0001';
    end if;
    v_session := public.open_session_for(p_org, p_session);
    perform 1 from public.cash_sessions where id = v_session for update;
    if p_kind = 'expense' and public.cash_expected(v_session) < p_amount then
      raise exception 'insufficient_cash' using errcode = 'P0001';
    end if;
  end if;

  insert into public.finance_movements (org_id, kind, category_id, amount, payment_method_id, occurred_on, description, source, cash_session_id)
  values (p_org, p_kind, p_category, round(p_amount, 2), p_method, p_occurred_on, nullif(btrim(p_description), ''), 'manual', v_session)
  returning id into v_id;

  if v_session is not null then
    insert into public.cash_movements (org_id, session_id, type, amount, description, reference_type, reference_id)
    values (p_org, v_session, p_kind, case when p_kind = 'income' then round(p_amount, 2) else -round(p_amount, 2) end,
            coalesce(nullif(btrim(p_description), ''), 'Movimiento de finanzas'), 'finance', v_id);
  end if;

  perform public.log_event(p_org, 'finance.' || p_kind, 'finance_movements', v_id::text, format('%s %s', p_description, p_amount));
  return v_id;
end;
$$;

-- Anulación de un movimiento manual: queda la reversión (no se borra nada).
-- Si el movimiento había pasado por una caja que sigue abierta, también se revierte en el cajón.
create or replace function public.void_finance_movement(p_org uuid, p_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mov  public.finance_movements;
  v_rev  uuid;
  v_open boolean;
begin
  perform public.require_permission(p_org, 'finance:manage');
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  select * into v_mov from public.finance_movements where id = p_id and org_id = p_org for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_mov.voided_at is not null or v_mov.reverses_id is not null then
    raise exception 'already_voided' using errcode = 'P0001';
  end if;
  if v_mov.source not in ('manual', 'cash') then
    raise exception 'void_from_source' using errcode = 'P0001'; -- se anula desde la venta / compra / cobro
  end if;
  if v_mov.cash_session_id is not null then
    select status = 'open' into v_open from public.cash_sessions where id = v_mov.cash_session_id for update;
    if not v_open then
      raise exception 'cash_session_closed' using errcode = 'P0001';
    end if;
  end if;

  update public.finance_movements set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason) where id = p_id;
  insert into public.finance_movements (org_id, kind, category_id, amount, payment_method_id, occurred_on, description, source, source_id, cash_session_id, reverses_id)
  values (p_org, v_mov.kind, v_mov.category_id, -v_mov.amount, v_mov.payment_method_id, public.org_local_date(p_org, now()),
          'Anulación: ' || btrim(p_reason), 'reversal', v_mov.id, v_mov.cash_session_id, v_mov.id)
  returning id into v_rev;

  if v_mov.cash_session_id is not null then
    insert into public.cash_movements (org_id, session_id, type, amount, description, reference_type, reference_id)
    values (p_org, v_mov.cash_session_id, v_mov.kind,
            case when v_mov.kind = 'income' then -v_mov.amount else v_mov.amount end,
            'Anulación: ' || btrim(p_reason), 'finance', v_rev);
  end if;

  perform public.log_event(p_org, 'finance.void', 'finance_movements', p_id::text, btrim(p_reason));
  return v_rev;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: cierre de caja con arqueo
-- ---------------------------------------------------------------------------
create or replace function public.close_cash_session(p_org uuid, p_session uuid, p_counted numeric, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s        public.cash_sessions;
  v_expected numeric(14,2);
  v_diff     numeric(14,2);
  v_summary  jsonb;
  v_tol      numeric(14,2);
begin
  perform public.require_permission(p_org, 'cash:operate');
  if p_counted is null or p_counted < 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  select * into v_s from public.cash_sessions where id = p_session and org_id = p_org for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_s.status <> 'open' then
    raise exception 'cash_closed' using errcode = 'P0001';
  end if;

  v_expected := public.cash_expected(p_session);
  v_diff := round(p_counted, 2) - v_expected;
  select cash_diff_tolerance into v_tol from public.organizations where id = p_org;
  if v_diff <> 0 and abs(v_diff) > v_tol and char_length(btrim(coalesce(p_notes, ''))) < 3 then
    raise exception 'difference_requires_note' using errcode = 'P0001';
  end if;

  -- Resumen del turno: movimientos del cajón por tipo y ventas por medio de pago.
  select jsonb_build_object(
    'cash', coalesce((select jsonb_object_agg(type, total) from (
                select type, sum(amount)::numeric(14,2) total from public.cash_movements where session_id = p_session group by type) t), '{}'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('method', name, 'kind', kind, 'total', total, 'count', n) order by total desc) from (
                select pm.name, pm.kind, sum(sp.amount)::numeric(14,2) total, count(distinct s.id) n
                from public.sales s
                join public.sale_payments sp on sp.sale_id = s.id
                join public.payment_methods pm on pm.id = sp.payment_method_id
                where s.cash_session_id = p_session and s.status = 'completed'
                group by pm.name, pm.kind) t), '[]'::jsonb),
    'sales_count', (select count(*) from public.sales where cash_session_id = p_session and status = 'completed'),
    'sales_total', (select coalesce(sum(total), 0) from public.sales where cash_session_id = p_session and status = 'completed'),
    'cancelled_count', (select count(*) from public.sales where cash_session_id = p_session and status = 'cancelled')
  ) into v_summary;

  update public.cash_sessions set
    status = 'closed', closed_by = auth.uid(), closed_at = now(),
    expected_cash = v_expected, counted_cash = round(p_counted, 2), difference = v_diff,
    closing_notes = nullif(btrim(p_notes), ''), summary = v_summary
  where id = p_session;

  perform public.log_event(p_org, 'cash.close', 'cash_sessions', p_session::text,
    format('Cierre de caja #%s: esperado %s, contado %s, diferencia %s', v_s.number, v_expected, p_counted, v_diff));

  return jsonb_build_object('expected', v_expected, 'counted', round(p_counted, 2), 'difference', v_diff, 'summary', v_summary);
end;
$$;
