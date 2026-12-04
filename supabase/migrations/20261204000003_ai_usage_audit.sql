-- =============================================================================
-- NEXUS — AI conversations, usage quotas, audit log, payment events
-- =============================================================================

create table public.ai_conversations (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade default auth.uid(),
  title       text not null default 'Nueva conversación' check (char_length(title) <= 120),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, id)
);
create index ai_conversations_idx on public.ai_conversations (org_id, user_id, updated_at desc);
create trigger ai_conversations_updated_at before update on public.ai_conversations
  for each row execute function public.set_updated_at();

create table public.ai_messages (
  id               text primary key,
  org_id           uuid not null,
  conversation_id  uuid not null,
  role             text not null check (role in ('user', 'assistant')),
  parts            jsonb not null default '[]'::jsonb,
  created_at       timestamptz not null default now(),
  foreign key (org_id, conversation_id) references public.ai_conversations (org_id, id) on delete cascade
);
create index ai_messages_idx on public.ai_messages (conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- Usage counters (per org, per metric, per month)
-- ---------------------------------------------------------------------------
create table public.usage_counters (
  org_id   uuid not null references public.organizations (id) on delete cascade,
  metric   text not null check (metric in ('ai_requests', 'reports')),
  period   date not null,
  count    integer not null default 0,
  primary key (org_id, metric, period)
);

-- Atomically consume one unit of quota. Returns remaining units (NULL = unlimited).
create or replace function public.consume_quota(p_org uuid, p_metric text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit  integer;
  v_period date := date_trunc('month', now())::date;
  v_count  integer;
begin
  if not public.is_org_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_metric not in ('ai_requests', 'reports') then
    raise exception 'invalid_metric' using errcode = 'P0001';
  end if;
  v_limit := public.org_limit(p_org, p_metric);

  insert into public.usage_counters (org_id, metric, period, count)
  values (p_org, p_metric, v_period, 0)
  on conflict (org_id, metric, period) do nothing;

  select count into v_count from public.usage_counters
    where org_id = p_org and metric = p_metric and period = v_period
    for update;

  if v_limit is not null and v_count >= v_limit then
    raise exception 'plan_limit_%', p_metric using errcode = 'P0001',
      hint = 'Alcanzaste el límite mensual de tu plan.';
  end if;

  update public.usage_counters set count = count + 1
    where org_id = p_org and metric = p_metric and period = v_period;

  return case when v_limit is null then null else v_limit - v_count - 1 end;
end;
$$;

-- Usage summary for the settings/billing page.
create or replace function public.org_usage(p_org uuid)
returns table (metric text, used bigint, max_value integer)
language sql
stable
security definer
set search_path = ''
as $$
  select 'users', (select count(*) from public.memberships where org_id = p_org), public.org_limit(p_org, 'users')
  where public.is_org_member(p_org)
  union all
  select 'records',
    (select count(*) from public.customers where org_id = p_org) +
    (select count(*) from public.products where org_id = p_org) +
    (select count(*) from public.sales where org_id = p_org) +
    (select count(*) from public.transactions where org_id = p_org and sale_id is null),
    public.org_limit(p_org, 'records')
  where public.is_org_member(p_org)
  union all
  select m.metric,
    coalesce((select u.count from public.usage_counters u
               where u.org_id = p_org and u.metric = m.metric
                 and u.period = date_trunc('month', now())::date), 0)::bigint,
    public.org_limit(p_org, m.metric)
  from (values ('ai_requests'), ('reports')) as m(metric)
  where public.is_org_member(p_org);
$$;

-- ---------------------------------------------------------------------------
-- Audit log (written by triggers and by the application)
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references public.organizations (id) on delete cascade,
  actor_id     uuid references auth.users (id) on delete set null,
  action       text not null check (char_length(action) <= 60),
  entity_type  text not null check (char_length(entity_type) <= 60),
  entity_id    text,
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index audit_logs_idx on public.audit_logs (org_id, created_at desc);

create or replace function public.audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    jsonb := to_jsonb(coalesce(new, old));
  v_org    uuid := (v_row ->> 'org_id')::uuid;
  v_id     text := coalesce(v_row ->> 'id', v_row ->> 'user_id');
  v_meta   jsonb := '{}'::jsonb;
begin
  if tg_table_name = 'organizations' then
    v_org := (v_row ->> 'id')::uuid;
  end if;
  -- Skip when the organization itself is being deleted (cascade).
  if not exists (select 1 from public.organizations where id = v_org) then
    return null;
  end if;

  if tg_table_name in ('customers', 'products') then
    v_meta := jsonb_build_object('name', v_row ->> 'name');
  elsif tg_table_name = 'transactions' then
    v_meta := jsonb_build_object('type', v_row ->> 'type', 'amount', v_row ->> 'amount');
  elsif tg_table_name = 'sales' then
    v_meta := jsonb_build_object('number', v_row ->> 'number', 'total', v_row ->> 'total', 'status', v_row ->> 'status');
  elsif tg_table_name = 'memberships' then
    v_meta := jsonb_build_object('user_id', v_row ->> 'user_id', 'role', v_row ->> 'role');
  elsif tg_table_name = 'invitations' then
    v_meta := jsonb_build_object('email', v_row ->> 'email', 'role', v_row ->> 'role');
  elsif tg_table_name = 'subscriptions' then
    v_meta := jsonb_build_object('plan', v_row ->> 'plan', 'status', v_row ->> 'status');
  end if;

  insert into public.audit_logs (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (v_org, auth.uid(), lower(tg_op), tg_table_name, v_id, v_meta);
  return null;
end;
$$;

create trigger audit_customers after insert or update or delete on public.customers
  for each row execute function public.audit_trigger();
create trigger audit_products after insert or update or delete on public.products
  for each row execute function public.audit_trigger();
create trigger audit_transactions after insert or update or delete on public.transactions
  for each row when (pg_trigger_depth() < 2) execute function public.audit_trigger();
create trigger audit_sales after insert or update on public.sales
  for each row execute function public.audit_trigger();
create trigger audit_memberships after insert or update or delete on public.memberships
  for each row execute function public.audit_trigger();
create trigger audit_invitations after insert or delete on public.invitations
  for each row execute function public.audit_trigger();
create trigger audit_subscriptions after insert or update on public.subscriptions
  for each row execute function public.audit_trigger();
create trigger audit_organizations after update on public.organizations
  for each row execute function public.audit_trigger();

-- Application-level events (e.g. report exported, AI used).
create or replace function public.log_event(p_org uuid, p_action text, p_entity_type text, p_entity_id text default null, p_metadata jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_org_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.audit_logs (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_org, auth.uid(), left(p_action, 60), left(p_entity_type, 60), p_entity_id, coalesce(p_metadata, '{}'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- Payment provider events (service role only — idempotency + traceability)
-- ---------------------------------------------------------------------------
create table public.payment_events (
  id            bigint generated always as identity primary key,
  provider      text not null,
  event_id      text not null,
  event_type    text,
  org_id        uuid references public.organizations (id) on delete set null,
  payload       jsonb not null,
  processed_at  timestamptz,
  error         text,
  created_at    timestamptz not null default now(),
  unique (provider, event_id)
);
