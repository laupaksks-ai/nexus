-- =============================================================================
-- BARBER OS — 0003 Operación: servicios, equipo, horarios, clientes, turnos y
-- cobros.
-- =============================================================================
-- Integridad multi-tenant: cada tabla expone unique (tenant_id, id) y las
-- referencias entre entidades usan FKs COMPUESTAS (tenant_id, x_id). Así es
-- imposible vincular un turno con un barbero, servicio o cliente de otra
-- barbería aunque se conozca su UUID.
-- Doble reserva: restricción EXCLUDE sobre (barbero, rango horario).
-- =============================================================================

create type public.timerange as range (subtype = time);

create type public.appointment_status as enum ('pending', 'confirmed', 'completed', 'cancelled', 'no_show');
create type public.appointment_source as enum ('online', 'staff', 'walk_in', 'whatsapp', 'ai');
create type public.payment_kind as enum ('service', 'product', 'tip', 'deposit', 'other');
create type public.payment_method as enum ('cash', 'debit_card', 'credit_card', 'bank_transfer', 'mercado_pago', 'other');

-- ---------------------------------------------------------------------------
-- Servicios
-- ---------------------------------------------------------------------------
create table public.services (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id) on delete cascade,
  name         text not null check (char_length(name) between 2 and 80),
  description  text check (char_length(description) <= 500),
  duration_min integer not null check (duration_min between 5 and 480),
  buffer_min   integer not null default 0 check (buffer_min between 0 and 120),
  price        numeric(12,2) not null check (price >= 0),
  active       boolean not null default true,
  sort_order   smallint not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (tenant_id, id)
);

create index services_tenant_idx on public.services (tenant_id, active, sort_order);

-- ---------------------------------------------------------------------------
-- Equipo (barberos y personal). El usuario es opcional: un barbero puede no
-- tener acceso al sistema. Si lo tiene, debe ser miembro de la barbería.
-- ---------------------------------------------------------------------------
create table public.employees (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants (id) on delete cascade,
  user_id         uuid,
  display_name    text not null check (char_length(display_name) between 2 and 80),
  phone           text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email           text check (char_length(email) <= 160),
  photo_path      text check (char_length(photo_path) <= 300),
  bio             text check (char_length(bio) <= 500),
  color           text not null default '#a1a1aa' check (color ~ '^#[0-9a-fA-F]{6}$'),
  commission_rate numeric(5,2) not null default 0 check (commission_rate between 0 and 100),
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, user_id),
  foreign key (tenant_id, user_id) references public.memberships (tenant_id, user_id) on delete set null (user_id)
);

create index employees_tenant_idx on public.employees (tenant_id, active);
create index employees_user_idx on public.employees (user_id) where user_id is not null;

create table public.employee_services (
  tenant_id     uuid not null,
  employee_id   uuid not null,
  service_id    uuid not null,
  custom_price  numeric(12,2) check (custom_price >= 0),
  custom_duration_min integer check (custom_duration_min between 5 and 480),
  created_at    timestamptz not null default now(),
  primary key (employee_id, service_id),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete cascade,
  foreign key (tenant_id, service_id) references public.services (tenant_id, id) on delete cascade
);

create index employee_services_service_idx on public.employee_services (tenant_id, service_id);

-- ---------------------------------------------------------------------------
-- Horarios semanales y descansos (weekday: 0 = domingo … 6 = sábado, igual que
-- extract(dow)). Sin solapamientos por barbero y día.
-- ---------------------------------------------------------------------------
create table public.working_hours (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null,
  employee_id uuid not null,
  weekday     smallint not null check (weekday between 0 and 6),
  start_time  time not null,
  end_time    time not null,
  created_at  timestamptz not null default now(),
  check (end_time > start_time),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete cascade,
  exclude using gist (employee_id with =, weekday with =, public.timerange(start_time, end_time) with &&)
);

create index working_hours_tenant_idx on public.working_hours (tenant_id, employee_id);

create table public.breaks (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null,
  employee_id uuid not null,
  weekday     smallint not null check (weekday between 0 and 6),
  start_time  time not null,
  end_time    time not null,
  label       text check (char_length(label) <= 60),
  created_at  timestamptz not null default now(),
  check (end_time > start_time),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete cascade,
  exclude using gist (employee_id with =, weekday with =, public.timerange(start_time, end_time) with &&)
);

create index breaks_tenant_idx on public.breaks (tenant_id, employee_id);

-- ---------------------------------------------------------------------------
-- Clientes. Teléfono en formato E.164, único por barbería. Las métricas
-- (última visita, frecuencia, total gastado) se calculan, no se duplican.
-- ---------------------------------------------------------------------------
create table public.customers (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id) on delete cascade,
  full_name     text not null check (char_length(full_name) between 2 and 120),
  phone         text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email         text check (char_length(email) <= 160),
  birthday      date,
  notes         text check (char_length(notes) <= 2000),
  preferences   text check (char_length(preferences) <= 1000),
  preferred_employee_id uuid,
  -- Consentimiento para comunicaciones promocionales (Ley 25.326).
  marketing_consent    boolean not null default false,
  marketing_consent_at timestamptz,
  consent_source       text check (consent_source in ('booking_form', 'in_person', 'whatsapp', 'import')),
  source        text not null default 'staff' check (source in ('online', 'staff', 'walk_in', 'whatsapp', 'ai', 'import')),
  archived_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, phone),
  foreign key (tenant_id, preferred_employee_id) references public.employees (tenant_id, id) on delete set null (preferred_employee_id),
  check (not marketing_consent or marketing_consent_at is not null)
);

create index customers_tenant_created_idx on public.customers (tenant_id, created_at desc);
create index customers_tenant_name_idx on public.customers (tenant_id, lower(full_name));

-- ---------------------------------------------------------------------------
-- Turnos
-- ---------------------------------------------------------------------------
create table public.appointments (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id) on delete cascade,
  customer_id   uuid not null,
  employee_id   uuid not null,
  service_id    uuid not null,
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  status        public.appointment_status not null default 'confirmed',
  source        public.appointment_source not null default 'staff',
  price         numeric(12,2) not null check (price >= 0),          -- precio al momento de reservar
  deposit_amount numeric(12,2) not null default 0 check (deposit_amount >= 0),
  notes         text check (char_length(notes) <= 1000),
  cancel_reason text check (char_length(cancel_reason) <= 300),
  cancelled_at  timestamptz,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, id),
  check (ends_at > starts_at and ends_at - starts_at <= interval '12 hours'),
  foreign key (tenant_id, customer_id) references public.customers (tenant_id, id),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id),
  foreign key (tenant_id, service_id) references public.services (tenant_id, id),
  -- Un barbero no puede tener dos turnos activos que se superpongan.
  constraint appointments_no_overlap exclude using gist (
    employee_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status in ('pending', 'confirmed', 'completed'))
);

create index appointments_tenant_start_idx on public.appointments (tenant_id, starts_at);
create index appointments_employee_start_idx on public.appointments (employee_id, starts_at);
create index appointments_customer_idx on public.appointments (tenant_id, customer_id, starts_at desc);

-- Valores por defecto tomados del servicio (precio y fin del turno).
create or replace function public.appointments_defaults()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_service public.services%rowtype;
begin
  select * into v_service from public.services where id = new.service_id and tenant_id = new.tenant_id;
  if found then
    if new.price is null then new.price := v_service.price; end if;
    if new.ends_at is null then new.ends_at := new.starts_at + make_interval(mins => v_service.duration_min); end if;
  end if;
  if tg_op = 'UPDATE' and new.status = 'cancelled' and old.status <> 'cancelled' then
    new.cancelled_at := coalesce(new.cancelled_at, now());
  end if;
  return new;
end;
$$;

create trigger appointments_defaults before insert or update on public.appointments
  for each row execute function public.appointments_defaults();

-- Historial inmutable de cada turno.
create table public.appointment_events (
  id             bigint generated always as identity primary key,
  tenant_id      uuid not null,
  appointment_id uuid not null,
  event          text not null check (event in ('created', 'status_changed', 'rescheduled', 'reassigned', 'updated')),
  from_status    public.appointment_status,
  to_status      public.appointment_status,
  old_starts_at  timestamptz,
  new_starts_at  timestamptz,
  actor_id       uuid,
  created_at     timestamptz not null default now(),
  foreign key (tenant_id, appointment_id) references public.appointments (tenant_id, id) on delete cascade
);

create index appointment_events_appt_idx on public.appointment_events (appointment_id, created_at);

create or replace function public.appointments_log_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_event text;
begin
  if tg_op = 'INSERT' then
    v_event := 'created';
  elsif new.status is distinct from old.status then
    v_event := 'status_changed';
  elsif new.starts_at is distinct from old.starts_at then
    v_event := 'rescheduled';
  elsif new.employee_id is distinct from old.employee_id then
    v_event := 'reassigned';
  else
    v_event := 'updated';
  end if;
  insert into public.appointment_events (tenant_id, appointment_id, event, from_status, to_status, old_starts_at, new_starts_at, actor_id)
  values (new.tenant_id, new.id, v_event,
          case when tg_op = 'UPDATE' then old.status end, new.status,
          case when tg_op = 'UPDATE' then old.starts_at end, new.starts_at,
          (select auth.uid()));
  return new;
end;
$$;

create trigger appointments_log_event after insert or update on public.appointments
  for each row execute function public.appointments_log_event();

create trigger appointment_events_immutable before update or delete on public.appointment_events
  for each row when (pg_trigger_depth() = 0) execute function public.audit_logs_immutable();

-- ---------------------------------------------------------------------------
-- Cobros. Solo inserción: nunca se modifican ni borran. Las correcciones se
-- registran como un asiento inverso (monto negativo que referencia al
-- original) — se habilitan en la fase 3 con su flujo y permisos.
-- ---------------------------------------------------------------------------
create table public.payments (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants (id) on delete cascade,
  appointment_id uuid,
  customer_id    uuid,
  employee_id    uuid,
  kind           public.payment_kind not null default 'service',
  method         public.payment_method not null,
  amount         numeric(12,2) not null check (amount <> 0),
  reverses_payment_id uuid,
  note           text check (char_length(note) <= 300),
  paid_at        timestamptz not null default now(),
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (tenant_id, id),
  check ((reverses_payment_id is null and amount > 0) or (reverses_payment_id is not null and amount < 0)),
  foreign key (tenant_id, appointment_id) references public.appointments (tenant_id, id),
  foreign key (tenant_id, customer_id) references public.customers (tenant_id, id),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id),
  foreign key (tenant_id, reverses_payment_id) references public.payments (tenant_id, id)
);

create index payments_tenant_paid_idx on public.payments (tenant_id, paid_at desc);
create index payments_appointment_idx on public.payments (appointment_id) where appointment_id is not null;

create trigger payments_immutable before update or delete on public.payments
  for each row when (pg_trigger_depth() = 0) execute function public.audit_logs_immutable();

-- ---------------------------------------------------------------------------
-- Triggers comunes
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['services', 'employees', 'customers', 'appointments'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
  end loop;
  foreach t in array array['services', 'employees', 'employee_services', 'working_hours', 'breaks', 'customers', 'appointments', 'invitations', 'notifications'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.forbid_tenant_change()', t || '_tenant_immutable', t);
  end loop;
end $$;
