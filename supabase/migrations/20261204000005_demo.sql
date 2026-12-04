-- =============================================================================
-- NEXUS — Demo organization
-- A demo org is a SEPARATE organization flagged is_demo = true and labelled as
-- such everywhere in the UI. Its data is fictitious and generated here.
-- Demo orgs do not count toward the organization limit nor the record limit.
-- =============================================================================

-- Organization limit ignores demo orgs.
create or replace function public.create_organization(
  p_name text,
  p_slug text,
  p_currency text default 'ARS',
  p_industry text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_org    uuid;
  v_limit  integer;
  v_owned  integer;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select max(coalesce(p.max_organizations, 2147483647)) into v_limit
    from public.memberships m
    join public.organizations o on o.id = m.org_id and not o.is_demo
    join public.plans p on p.id = public.org_plan(m.org_id)
    where m.user_id = v_user and m.role = 'owner';
  v_limit := coalesce(v_limit, (select max_organizations from public.plans where id = 'free'));

  select count(*) into v_owned
    from public.memberships m join public.organizations o on o.id = m.org_id
    where m.user_id = v_user and m.role = 'owner' and not o.is_demo;
  if v_limit is not null and v_owned >= v_limit then
    raise exception 'plan_limit_organizations' using errcode = 'P0001',
      hint = 'Tu plan no permite crear más empresas.';
  end if;

  insert into public.organizations (name, slug, currency, industry, created_by)
  values (trim(p_name), lower(trim(p_slug)), upper(coalesce(p_currency, 'ARS')), p_industry, v_user)
  returning id into v_org;

  insert into public.memberships (org_id, user_id, role) values (v_org, v_user, 'owner');
  insert into public.subscriptions (org_id, plan, status) values (v_org, 'free', 'active');

  insert into public.categories (org_id, name, kind, is_system) values
    (v_org, 'Ventas', 'income', true),
    (v_org, 'Servicios', 'income', false),
    (v_org, 'Otros ingresos', 'income', false),
    (v_org, 'Compras de mercadería', 'expense', true),
    (v_org, 'Sueldos', 'expense', false),
    (v_org, 'Alquiler', 'expense', false),
    (v_org, 'Servicios e impuestos', 'expense', false),
    (v_org, 'Marketing', 'expense', false),
    (v_org, 'Otros gastos', 'expense', false),
    (v_org, 'General', 'product', false);

  return v_org;
end;
$$;

-- Record limit ignores demo orgs (their size is bounded by the seed).
create or replace function public.enforce_record_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_count bigint;
begin
  if exists (select 1 from public.organizations where id = new.org_id and is_demo) then
    return new;
  end if;
  v_limit := public.org_limit(new.org_id, 'records');
  if v_limit is null then
    return new;
  end if;
  select
    (select count(*) from public.customers where org_id = new.org_id) +
    (select count(*) from public.products where org_id = new.org_id) +
    (select count(*) from public.sales where org_id = new.org_id) +
    (select count(*) from public.transactions where org_id = new.org_id and sale_id is null)
  into v_count;
  if v_count >= v_limit then
    raise exception 'plan_limit_records' using errcode = 'P0001',
      hint = 'Alcanzaste el límite de registros de tu plan.';
  end if;
  return new;
end;
$$;

create or replace function public.create_demo_organization()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user     uuid := auth.uid();
  v_org      uuid;
  v_today    date := current_date;
  v_start    date := (date_trunc('month', current_date) - interval '12 months')::date;
  v_day      date;
  v_month    date;
  v_months   integer;
  v_p        record;
  v_products uuid[];
  v_prices   numeric[];
  v_customers uuid[];
  v_items    jsonb;
  v_n        integer;
  v_idx      integer;
  v_qty      integer;
  v_cust     uuid;
  v_rate     numeric;
  v_progress numeric;
  v_cat      record;
  v_purchase numeric;
  v_target   numeric;
  v_stock    numeric;
  v_methods  text[] := array['cash', 'debit', 'credit', 'transfer', 'mercadopago'];
  i          integer;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if exists (select 1 from public.memberships m join public.organizations o on o.id = m.org_id
             where m.user_id = v_user and o.is_demo) then
    raise exception 'demo_exists' using errcode = 'P0001', hint = 'Ya tenés una empresa de demostración.';
  end if;

  perform setseed(0.4242);

  insert into public.organizations (name, slug, currency, industry, is_demo, created_by)
  values ('Demo — Café Aurora', 'demo-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12), 'ARS',
          'Cafetería y tienda (DATOS FICTICIOS)', true, v_user)
  returning id into v_org;
  insert into public.memberships (org_id, user_id, role) values (v_org, v_user, 'owner');
  insert into public.subscriptions (org_id, plan, status) values (v_org, 'free', 'active');
  insert into public.categories (org_id, name, kind, is_system) values
    (v_org, 'Ventas', 'income', true), (v_org, 'Servicios', 'income', false),
    (v_org, 'Compras de mercadería', 'expense', true), (v_org, 'Sueldos', 'expense', false),
    (v_org, 'Alquiler', 'expense', false), (v_org, 'Servicios e impuestos', 'expense', false),
    (v_org, 'Marketing', 'expense', false), (v_org, 'Café', 'product', false),
    (v_org, 'Accesorios', 'product', false), (v_org, 'Pastelería', 'product', false);

  -- Products: (name, sku, cost, price, initial stock, min stock, restock target, category)
  for v_p in
    select * from (values
      ('Café en grano 1 kg',       'CAF-001', 9000,  16500, 60, 12, 60, 'Café'),
      ('Café molido 500 g',        'CAF-002', 4800,  8900,  80, 15, 80, 'Café'),
      ('Cápsulas compatibles x10', 'CAF-003', 2600,  5200,  90, 20, 90, 'Café'),
      ('Té en hebras 250 g',       'TE-001',  2100,  4300,  40, 8,  40, 'Café'),
      ('Taza de cerámica',         'ACC-001', 3500,  7900,  30, 6,  30, 'Accesorios'),
      ('Prensa francesa',          'ACC-002', 12000, 21000, 15, 4,  15, 'Accesorios'),
      ('Molinillo manual',         'ACC-003', 18000, 29500, 10, 4,  0,  'Accesorios'),
      ('Vaso térmico',             'ACC-004', 8800,  9900,  30, 6,  30, 'Accesorios'),
      ('Filtros de papel x100',    'ACC-005', 900,   2200,  120, 25, 120, 'Accesorios'),
      ('Kit barista profesional',  'ACC-006', 25000, 42000, 6,  1,  0,  'Accesorios'),
      ('Alfajores artesanales x6', 'PAS-001', 2400,  4500,  60, 12, 60, 'Pastelería'),
      ('Budín de limón',           'PAS-002', 2800,  5900,  30, 8,  30, 'Pastelería'),
      ('Chocolate amargo 70%',     'PAS-003', 1600,  3100,  50, 10, 50, 'Pastelería')
    ) as t(name, sku, cost, price, stock, min_stock, target, cat)
  loop
    insert into public.products (org_id, sku, name, category_id, unit_cost, sale_price, stock, min_stock, created_by)
    values (v_org, v_p.sku, v_p.name,
            (select id from public.categories where org_id = v_org and kind = 'product' and name = v_p.cat),
            v_p.cost, v_p.price, v_p.stock, v_p.min_stock, v_user);
  end loop;
  -- Kit barista never sells (dead stock); molinillo is not restocked (low stock).
  select array_agg(id order by sku), array_agg(sale_price order by sku) into v_products, v_prices
    from public.products where org_id = v_org and sku <> 'ACC-006';

  -- Customers
  insert into public.customers (org_id, name, email, phone, company, tags, created_by, created_at)
  select v_org, n, lower(replace(split_part(n, ' ', 1), 'í', 'i')) || '.' || c.k || '@ejemplo.test',
         '+54 9 11 5' || lpad((1000000 + c.k * 7919 % 8999999)::text, 7, '0'),
         case when c.k % 5 = 0 then 'Oficina ' || c.k else null end,
         case when c.k % 4 = 0 then array['mayorista'] when c.k % 3 = 0 then array['frecuente'] else '{}'::text[] end,
         v_user, v_start + (c.k::int * 3)
  from unnest(array['Lucía Fernández','Martín Gómez','Sofía Rodríguez','Mateo López','Valentina Díaz','Benjamín Pérez',
                    'Camila Romero','Joaquín Sosa','Martina Álvarez','Tomás Ruiz','Julieta Torres','Lautaro Flores',
                    'Emilia Acosta','Thiago Benítez','Catalina Medina','Bautista Herrera','Mía Suárez','Felipe Castro',
                    'Delfina Ríos','Agustín Molina','Paula Ortiz','Nicolás Silva','Renata Rojas','Ignacio Vega']) with ordinality as c(n, k);
  select array_agg(id order by created_at, name) into v_customers from public.customers where org_id = v_org;

  -- Daily sales with growth + December seasonality; monthly restock & expenses.
  v_day := v_start;
  while v_day <= v_today loop
    if extract(day from v_day) = 1 then
      v_month := v_day;
      v_months := (extract(year from age(v_day, v_start)) * 12 + extract(month from age(v_day, v_start)))::integer;
      -- Restock to target (except discontinued items) and record the purchase as an expense
      v_purchase := 0;
      for v_p in select p.id, p.unit_cost, p.stock, p.sku from public.products p where p.org_id = v_org loop
        v_target := case v_p.sku when 'ACC-003' then 0 when 'ACC-006' then 0 else
          (select t.target from (values ('CAF-001',60),('CAF-002',80),('CAF-003',90),('TE-001',40),('ACC-001',30),('ACC-002',15),
                                        ('ACC-004',30),('ACC-005',120),('PAS-001',60),('PAS-002',30),('PAS-003',50)) t(sku, target)
            where t.sku = v_p.sku) end;
        if v_target is not null and v_p.stock < v_target and v_day > v_start then
          insert into public.inventory_movements (org_id, product_id, type, quantity, unit_cost, reason, created_by, created_at)
          values (v_org, v_p.id, 'purchase', v_target - v_p.stock, v_p.unit_cost, 'Reposición mensual (demo)', v_user, v_day);
          v_purchase := v_purchase + (v_target - v_p.stock) * v_p.unit_cost;
        end if;
      end loop;

      for v_cat in select id, name from public.categories where org_id = v_org and kind = 'expense' loop
        insert into public.transactions (org_id, type, amount, occurred_on, category_id, description, payment_method, created_by)
        select v_org, 'expense', amt, v_day + off, v_cat.id, d, 'transfer', v_user
        from (values
          ('Alquiler', 100000 + v_months * 2500, 'Alquiler del local', 4),
          ('Sueldos', 150000 + v_months * 4000, 'Sueldos del personal', 4),
          ('Servicios e impuestos', 38000 + (random() * 14000)::int + v_months * 900, 'Luz, gas, internet e impuestos', 9),
          ('Marketing', case when v_day = (date_trunc('month', v_today) - interval '1 month')::date then 98000 else 30000 + (random() * 9000)::int end,
           'Publicidad en redes', 12),
          ('Compras de mercadería', v_purchase, 'Reposición de mercadería', 1)
        ) as e(cat, amt, d, off)
        where e.cat = v_cat.name and e.amt > 0 and v_day + off <= v_today;
      end loop;
    end if;

    -- expected sales per day: grows from ~1.0 to ~1.9, +60% in December, fewer on Sundays
    v_progress := (v_day - v_start)::numeric / greatest(v_today - v_start, 1);
    v_rate := (1.5 + 1.1 * v_progress)
              * case when extract(month from v_day) = 12 then 1.6 else 1 end
              * case when extract(dow from v_day) = 0 then 0.4 else 1 end;
    v_n := floor(v_rate + random())::integer;

    for i in 1..v_n loop
      v_items := '[]'::jsonb;
      for v_idx in 1..(1 + floor(random() * 2.4)::integer) loop
        -- coffee products sell more often
        v_qty := 1 + floor(random() * random() * 3)::integer;
        v_items := v_items || jsonb_build_object(
          'product_id', v_products[1 + floor(power(random(), 1.6) * array_length(v_products, 1))::integer],
          'quantity', v_qty);
      end loop;
      -- merge duplicate products and drop items without stock
      select coalesce(jsonb_agg(jsonb_build_object('product_id', pid, 'quantity', q)), '[]'::jsonb) into v_items
      from (
        select (x ->> 'product_id')::uuid pid, sum((x ->> 'quantity')::int) q
        from jsonb_array_elements(v_items) x group by 1
      ) agg
      join public.products p on p.id = agg.pid and p.stock >= agg.q;
      continue when jsonb_array_length(v_items) = 0;

      v_cust := null;
      if random() < 0.7 then
        v_idx := 1 + floor(power(random(), 1.8) * array_length(v_customers, 1))::integer;
        -- the last 5 customers stopped buying ~4 months ago (churn signal)
        if v_idx <= array_length(v_customers, 1) - 5 or v_day < v_today - 120 then
          v_cust := v_customers[v_idx];
        end if;
      end if;

      perform public.create_sale(v_org, v_items, v_cust, v_day, 0,
                                 v_methods[1 + floor(random() * 5)::integer], null);
    end loop;
    v_day := v_day + 1;
  end loop;

  insert into public.customer_notes (org_id, customer_id, author_id, body)
  values (v_org, v_customers[1], v_user, 'Prefiere café de especialidad. Consultar por suscripción mensual. (nota de demostración)');

  return v_org;
end;
$$;

grant execute on function public.create_demo_organization() to authenticated;
