-- =============================================================================
-- NEXUS REPAIR — Datos de DEMOSTRACIÓN (no es parte de las migraciones)
-- =============================================================================
-- Crea un negocio de prueba marcado con tenants.is_demo = true, con clientes,
-- productos, órdenes en distintos estados, repuestos, pagos, una caja abierta,
-- una venta, una compra y gastos de ejemplo.
--
-- * NO lo ejecutes en el proyecto de producción: usá un proyecto de Supabase
--   aparte (staging/demo). No está incluido en instalar-todo.sql.
-- * Todo pasa por las mismas funciones que usa la aplicación
--   (create_tenant, create_repair_order, adjust_stock, add_repair_part,
--   change_repair_status, register_payment, open_cash_register, create_sale,
--   register_purchase), así que respeta permisos, stock,
--   historial y reglas de entrega. Se ejecuta "como" el usuario dueño.
-- * Los nombres, teléfonos y equipos son ficticios. Los teléfonos usan el
--   prefijo 351 555-xxxx (no asignado) y los clientes llevan la etiqueta "demo".
--
-- Uso: registrate en la app con el correo que quieras usar como dueño del
-- negocio demo, reemplazá el correo de abajo y ejecutá el archivo completo en
-- Supabase → SQL Editor (o con psql). Se puede ejecutar más de una vez: cada
-- ejecución crea un negocio demo nuevo (respetando el límite de negocios por
-- usuario).
-- =============================================================================

do $$
declare
  v_owner_email text := 'reemplazar@ejemplo.com';   -- <<< CAMBIAR

  v_user uuid;
  v_tenant uuid;
  v_cash uuid;
  v_transfer uuid;
  v_cat_screens uuid;
  v_cat_batteries uuid;
  v_cat_accessories uuid;
  v_supplier uuid;
  c uuid[] := '{}';
  p uuid[] := '{}';
  o uuid;
  v_id uuid;
  r record;
begin
  select id into v_user from auth.users where lower(email) = lower(trim(v_owner_email));
  if v_user is null then
    raise exception 'No existe un usuario con el correo %. Registrate primero en la app y editá v_owner_email.', v_owner_email;
  end if;

  -- A partir de acá, auth.uid() devuelve el dueño: las funciones validan permisos como en la app.
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  v_tenant := public.create_tenant('Taller Demo NEXUS', 'demo-' || substr(md5(random()::text), 1, 6),
                                   '351 555-0100', 'Córdoba', 'Córdoba');
  update public.tenants
     set is_demo = true,
         address = 'Av. Siempre Viva 742 (dirección ficticia)',
         receipt_terms = 'NEGOCIO DE DEMOSTRACIÓN. Los equipos no retirados en 90 días se consideran abandonados. '
                      || 'El taller no se responsabiliza por la información del equipo: hacé una copia antes de dejarlo.'
   where id = v_tenant;

  select id into v_cash from public.payment_methods where tenant_id = v_tenant and kind = 'cash' order by sort_order limit 1;
  select id into v_transfer from public.payment_methods where tenant_id = v_tenant and kind = 'transfer' order by sort_order limit 1;
  v_transfer := coalesce(v_transfer, v_cash);

  -- ---------------------------------------------------------------- Catálogo
  -- Las categorías por defecto las crea el alta del negocio.
  select id into v_cat_screens from public.categories where tenant_id = v_tenant and name = 'Pantallas';
  select id into v_cat_batteries from public.categories where tenant_id = v_tenant and name = 'Baterías';
  select id into v_cat_accessories from public.categories where tenant_id = v_tenant and name = 'Accesorios';
  insert into public.suppliers (tenant_id, name, phone) values (v_tenant, 'Distribuidora Demo', '351 555-0199') returning id into v_supplier;

  for r in
    select * from (values
      ('PAN-A12',  'Módulo pantalla Galaxy A12',      v_cat_screens,     'Samsung',  'Galaxy A12',   18000, 38000, 4, 2),
      ('PAN-G20',  'Módulo pantalla Moto G20',        v_cat_screens,     'Motorola', 'Moto G20',     16500, 35000, 1, 2),
      ('PAN-IP11', 'Pantalla iPhone 11 (incell)',     v_cat_screens,     'Apple',    'iPhone 11',    32000, 65000, 2, 1),
      ('BAT-IP11', 'Batería iPhone 11',               v_cat_batteries,   'Apple',    'iPhone 11',    14000, 30000, 3, 2),
      ('BAT-A32',  'Batería Galaxy A32',              v_cat_batteries,   'Samsung',  'Galaxy A32',    9000, 21000, 0, 2),
      ('PIN-TC',   'Pin de carga USB-C genérico',     v_cat_accessories, null,       null,             1500,  6000, 12, 5),
      ('VID-TEMP', 'Vidrio templado universal 6.5"',  v_cat_accessories, null,       null,              800,  4500, 25, 10)
    ) as t(sku, name, cat, brand, model, cost, price, stock, min_stock)
  loop
    insert into public.products (tenant_id, sku, name, category_id, compatible_brand, compatible_model, supplier_id,
                                 purchase_price, sale_price, min_stock)
    values (v_tenant, r.sku, r.name, r.cat, r.brand, r.model, v_supplier, r.cost, r.price, r.min_stock)
    returning id into v_id;
    if r.stock > 0 then
      perform public.adjust_stock(v_id, r.stock, 'Stock inicial (demo)', r.cost);
    end if;
    p := p || v_id;
  end loop;

  -- ---------------------------------------------------------------- Clientes
  for r in
    select * from (values
      ('Lucía Fernández (demo)', '351 555-0101', 'frequent', true),
      ('Martín Gómez (demo)',    '351 555-0102', 'regular',  false),
      ('Sofía Herrera (demo)',   '351 555-0103', 'regular',  true),
      ('Diego Paz (demo)',       '351 555-0104', 'business', false),
      ('Valentina Ruiz (demo)',  '351 555-0105', 'regular',  false)
    ) as t(name, phone, segment, consent)
  loop
    insert into public.customers (tenant_id, full_name, phone, segment, tags, marketing_consent, marketing_consent_at, created_by)
    values (v_tenant, r.name, r.phone, r.segment, array['demo'], r.consent, case when r.consent then now() end, v_user)
    returning id into v_id;
    c := c || v_id;
  end loop;

  -- Caja del día abierta: los cobros y gastos en efectivo entran en el arqueo.
  perform public.open_cash_register(v_tenant, 5000);

  -- ---------------------------------------------------------------- Órdenes
  -- 1) Recién recibida
  perform public.create_repair_order(v_tenant, c[1], null,
    jsonb_build_object('brand', 'Samsung', 'model', 'Galaxy A12', 'color', 'Negro'),
    jsonb_build_object('reported_issue', 'Pantalla rota, el táctil no responde', 'intake_condition', 'Marco con golpe en esquina',
                       'accessories', 'Funda', 'quoted_price', 45000, 'estimated_delivery_at', now() + interval '2 days',
                       'customer_accepted', true));

  -- 2) En reparación con repuesto de stock y seña
  o := public.create_repair_order(v_tenant, c[2], null,
    jsonb_build_object('brand', 'Apple', 'model', 'iPhone 11', 'color', 'Blanco'),
    jsonb_build_object('reported_issue', 'La batería dura poco y se apaga al 30 %', 'quoted_price', 38000,
                       'estimated_delivery_at', now() + interval '1 day', 'customer_accepted', true));
  perform public.change_repair_status(o, 'diagnosing', 'Batería al 71 % de salud');
  perform public.add_repair_part(o, p[4], 1);
  perform public.change_repair_status(o, 'repairing', null);
  perform public.register_payment(o, 10000, v_transfer, 'Seña demo', null, gen_random_uuid()::text);

  -- 3) Atrasada: esperando repuesto con fecha prometida vencida
  o := public.create_repair_order(v_tenant, c[3], null,
    jsonb_build_object('brand', 'Samsung', 'model', 'Galaxy A32'),
    jsonb_build_object('reported_issue', 'Batería hinchada', 'quoted_price', 29000,
                       'estimated_delivery_at', now() - interval '2 days', 'customer_accepted', true));
  perform public.change_repair_status(o, 'diagnosing', null);
  perform public.change_repair_status(o, 'awaiting_parts', 'Sin stock de batería A32: pedida al proveedor');

  -- 4) Lista para retirar con saldo pendiente
  o := public.create_repair_order(v_tenant, c[4], null,
    jsonb_build_object('brand', 'Motorola', 'model', 'Moto G20', 'color', 'Azul'),
    jsonb_build_object('reported_issue', 'No carga', 'quoted_price', 15000, 'customer_accepted', true));
  perform public.change_repair_status(o, 'diagnosing', 'Pin de carga con sulfato');
  perform public.add_repair_part(o, p[6], 1);
  perform public.change_repair_status(o, 'repairing', null);
  perform public.change_repair_status(o, 'testing', null);
  update public.repair_orders set final_price = 15000 where id = o;
  perform public.change_repair_status(o, 'ready', 'Carga correctamente');

  -- 5) Entregada y pagada (genera garantía)
  o := public.create_repair_order(v_tenant, c[1], null,
    jsonb_build_object('brand', 'Apple', 'model', 'iPhone 11', 'color', 'Negro'),
    jsonb_build_object('reported_issue', 'Pantalla con líneas verdes', 'quoted_price', 72000, 'customer_accepted', true));
  perform public.change_repair_status(o, 'diagnosing', null);
  perform public.add_repair_part(o, p[3], 1);
  perform public.change_repair_status(o, 'repairing', null);
  perform public.change_repair_status(o, 'testing', null);
  update public.repair_orders set final_price = 72000 where id = o;
  perform public.change_repair_status(o, 'ready', null);
  perform public.register_payment(o, 72000, v_cash, null, 'Pago total demo', gen_random_uuid()::text);
  perform public.change_repair_status(o, 'delivered', 'Retiró el titular');

  -- 6) Presupuesto enviado, esperando respuesta
  o := public.create_repair_order(v_tenant, c[5], null,
    jsonb_build_object('brand', 'Xiaomi', 'model', 'Redmi Note 10'),
    jsonb_build_object('reported_issue', 'Se mojó, no enciende', 'intake_condition', 'Humedad visible en bandeja SIM',
                       'customer_accepted', true));
  update public.repair_orders set quoted_price = 55000 where id = o;
  perform public.change_repair_status(o, 'diagnosing', 'Placa con corrosión');
  perform public.change_repair_status(o, 'quote_sent', 'Presupuesto por WhatsApp');

  -- ---------------------------------------------------------------- Finanzas
  -- Venta de mostrador (descuenta stock y queda cobrada)
  perform public.create_sale(v_tenant, c[3],
    jsonb_build_array(jsonb_build_object('product_id', p[7], 'quantity', 2, 'unit_price', 4500),
                      jsonb_build_object('description', 'Colocación de vidrio templado', 'quantity', 1, 'unit_price', 2000)),
    v_cash, 'Venta demo', gen_random_uuid()::text);

  -- Compra al proveedor pagada por transferencia (ingresa stock y genera el gasto)
  perform public.register_purchase(v_tenant, v_supplier,
    jsonb_build_array(jsonb_build_object('product_id', p[5], 'quantity', 3, 'unit_cost', 9000)),
    current_date, 'FC-A-0001 (demo)', null, v_transfer);

  -- Gastos del negocio y un retiro personal
  insert into public.expenses (tenant_id, category, description, amount, method_id, created_by) values
    (v_tenant, 'rent', 'Alquiler del local (demo)', 180000, v_transfer, v_user),
    (v_tenant, 'transport', 'Cadete (demo)', 3500, v_cash, v_user);
  insert into public.expenses (tenant_id, category, scope, description, amount, method_id, created_by)
  values (v_tenant, 'withdrawal', 'personal', 'Retiro del dueño (demo)', 20000, v_transfer, v_user);

  raise notice 'Negocio demo creado: % (dueño %)', v_tenant, v_owner_email;
end;
$$;
