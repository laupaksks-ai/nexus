-- =============================================================================
-- NEXUS — Row Level Security, grants and tenant-immutability
-- =============================================================================
-- Permission matrix (mirrored in src/lib/auth/permissions.ts)
--   employee : read business data; create customers, notes, transactions,
--              inventory movements and sales; edit customers.
--   admin    : + edit/delete business data, manage products & categories,
--              invite members, void sales, read audit log.
--   owner    : + change roles, billing, delete organization.
-- =============================================================================

-- created_by defaults
alter table public.customers    alter column created_by set default auth.uid();
alter table public.products     alter column created_by set default auth.uid();
alter table public.transactions alter column created_by set default auth.uid();
alter table public.invitations  alter column invited_by set default auth.uid();

-- org_id is immutable on every tenant table.
create or replace function public.prevent_org_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.org_id is distinct from old.org_id then
    raise exception 'org_id_immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['memberships','invitations','categories','customers','customer_notes','products',
                           'sales','sale_items','inventory_movements','transactions','ai_conversations',
                           'ai_messages','usage_counters','audit_logs','subscriptions']
  loop
    execute format('create trigger %I before update on public.%I for each row execute function public.prevent_org_change()',
                   t || '_org_immutable', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['plans','profiles','organizations','memberships','subscriptions','invitations',
                           'categories','customers','customer_notes','products','sales','sale_items',
                           'inventory_movements','transactions','ai_conversations','ai_messages',
                           'usage_counters','audit_logs','payment_events']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants (RLS still applies on top of these)
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon;
grant usage on schema public to anon, authenticated;

grant select on public.plans to anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select, update, delete on public.organizations to authenticated;
grant select, update, delete on public.memberships to authenticated;
grant select on public.subscriptions to authenticated;
grant select, insert, delete on public.invitations to authenticated;
grant select, insert, update, delete on public.categories to authenticated;
grant select, insert, update, delete on public.customers to authenticated;
grant select, insert, delete on public.customer_notes to authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select on public.sales, public.sale_items to authenticated;
grant select, insert on public.inventory_movements to authenticated;
grant select, insert, update, delete on public.transactions to authenticated;
grant select, insert, update, delete on public.ai_conversations to authenticated;
grant select, insert, delete on public.ai_messages to authenticated;
grant select on public.usage_counters to authenticated;
grant select on public.audit_logs to authenticated;
-- payment_events: no grants (service role only)

grant execute on function
  public.is_org_member(uuid),
  public.org_role_of(uuid),
  public.has_org_role(uuid, public.org_role[]),
  public.shares_org_with(uuid),
  public.org_plan(uuid),
  public.org_limit(uuid, text),
  public.create_organization(text, text, text, text),
  public.accept_invitation(uuid),
  public.get_invitation(uuid),
  public.create_sale(uuid, jsonb, uuid, date, numeric, text, text),
  public.void_sale(uuid, text),
  public.consume_quota(uuid, text),
  public.org_usage(uuid),
  public.log_event(uuid, text, text, text, jsonb)
to authenticated;

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------
create policy plans_read on public.plans for select to anon, authenticated using (is_public);

-- profiles
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_org_with(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- organizations
create policy organizations_read on public.organizations for select to authenticated
  using (public.is_org_member(id));
create policy organizations_update on public.organizations for update to authenticated
  using (public.has_org_role(id, '{owner,admin}')) with check (public.has_org_role(id, '{owner,admin}'));
create policy organizations_delete on public.organizations for delete to authenticated
  using (public.has_org_role(id, '{owner}'));

-- memberships
create policy memberships_read on public.memberships for select to authenticated
  using (public.is_org_member(org_id));
create policy memberships_update on public.memberships for update to authenticated
  using (public.has_org_role(org_id, '{owner}')) with check (public.has_org_role(org_id, '{owner}'));
create policy memberships_delete on public.memberships for delete to authenticated
  using (
    user_id = auth.uid()
    or public.has_org_role(org_id, '{owner}')
    or (public.has_org_role(org_id, '{admin}') and role = 'employee')
  );

-- subscriptions (read-only for members)
create policy subscriptions_read on public.subscriptions for select to authenticated
  using (public.is_org_member(org_id));

-- invitations
create policy invitations_read on public.invitations for select to authenticated
  using (public.has_org_role(org_id, '{owner,admin}'));
create policy invitations_insert on public.invitations for insert to authenticated
  with check (public.has_org_role(org_id, '{owner,admin}') and invited_by = auth.uid());
create policy invitations_delete on public.invitations for delete to authenticated
  using (public.has_org_role(org_id, '{owner,admin}'));

-- categories
create policy categories_read on public.categories for select to authenticated
  using (public.is_org_member(org_id));
create policy categories_insert on public.categories for insert to authenticated
  with check (public.has_org_role(org_id, '{owner,admin}') and not is_system);
create policy categories_update on public.categories for update to authenticated
  using (public.has_org_role(org_id, '{owner,admin}') and not is_system)
  with check (public.has_org_role(org_id, '{owner,admin}') and not is_system);
create policy categories_delete on public.categories for delete to authenticated
  using (public.has_org_role(org_id, '{owner,admin}') and not is_system);

-- customers
create policy customers_read on public.customers for select to authenticated
  using (public.is_org_member(org_id));
create policy customers_insert on public.customers for insert to authenticated
  with check (public.is_org_member(org_id) and created_by = auth.uid());
create policy customers_update on public.customers for update to authenticated
  using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));
create policy customers_delete on public.customers for delete to authenticated
  using (public.has_org_role(org_id, '{owner,admin}'));

-- customer notes
create policy customer_notes_read on public.customer_notes for select to authenticated
  using (public.is_org_member(org_id));
create policy customer_notes_insert on public.customer_notes for insert to authenticated
  with check (public.is_org_member(org_id) and author_id = auth.uid());
create policy customer_notes_delete on public.customer_notes for delete to authenticated
  using (author_id = auth.uid() or public.has_org_role(org_id, '{owner,admin}'));

-- products
create policy products_read on public.products for select to authenticated
  using (public.is_org_member(org_id));
create policy products_insert on public.products for insert to authenticated
  with check (public.has_org_role(org_id, '{owner,admin}') and created_by = auth.uid());
create policy products_update on public.products for update to authenticated
  using (public.has_org_role(org_id, '{owner,admin}')) with check (public.has_org_role(org_id, '{owner,admin}'));
create policy products_delete on public.products for delete to authenticated
  using (public.has_org_role(org_id, '{owner,admin}'));

-- sales (writes only through create_sale / void_sale)
create policy sales_read on public.sales for select to authenticated
  using (public.is_org_member(org_id));
create policy sale_items_read on public.sale_items for select to authenticated
  using (public.is_org_member(org_id));

-- inventory movements (append-only)
create policy inventory_movements_read on public.inventory_movements for select to authenticated
  using (public.is_org_member(org_id));
create policy inventory_movements_insert on public.inventory_movements for insert to authenticated
  with check (
    public.is_org_member(org_id)
    and created_by = auth.uid()
    and sale_id is null
    and type in ('purchase', 'adjustment_in', 'adjustment_out', 'return')
  );

-- transactions
create policy transactions_read on public.transactions for select to authenticated
  using (public.is_org_member(org_id));
create policy transactions_insert on public.transactions for insert to authenticated
  with check (public.is_org_member(org_id) and created_by = auth.uid() and sale_id is null);
create policy transactions_update on public.transactions for update to authenticated
  using (public.has_org_role(org_id, '{owner,admin}')) with check (public.has_org_role(org_id, '{owner,admin}') and sale_id is null);
create policy transactions_delete on public.transactions for delete to authenticated
  using (public.has_org_role(org_id, '{owner,admin}'));

-- AI conversations: private to each user inside their org
create policy ai_conversations_all on public.ai_conversations for all to authenticated
  using (user_id = auth.uid() and public.is_org_member(org_id))
  with check (user_id = auth.uid() and public.is_org_member(org_id));
create policy ai_messages_read on public.ai_messages for select to authenticated
  using (exists (select 1 from public.ai_conversations c
                 where c.id = conversation_id and c.org_id = ai_messages.org_id and c.user_id = auth.uid()));
create policy ai_messages_insert on public.ai_messages for insert to authenticated
  with check (exists (select 1 from public.ai_conversations c
                      where c.id = conversation_id and c.org_id = ai_messages.org_id and c.user_id = auth.uid()));
create policy ai_messages_delete on public.ai_messages for delete to authenticated
  using (exists (select 1 from public.ai_conversations c
                 where c.id = conversation_id and c.org_id = ai_messages.org_id and c.user_id = auth.uid()));

-- usage & audit
create policy usage_counters_read on public.usage_counters for select to authenticated
  using (public.is_org_member(org_id));
create policy audit_logs_read on public.audit_logs for select to authenticated
  using (public.has_org_role(org_id, '{owner,admin}'));
