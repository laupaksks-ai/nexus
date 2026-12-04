-- =============================================================================
-- NEXUS · Billing (Mercado Pago preapprovals)
-- A checkout never changes the active plan by itself: the new preapproval id
-- is stored as "pending" and only a server-verified 'authorized' status
-- (fetched from the Mercado Pago API by the webhook / sync) activates it.
-- =============================================================================

alter table public.subscriptions
  add column if not exists pending_provider_subscription_id text,
  add column if not exists pending_since timestamptz,
  add column if not exists cancel_at_period_end boolean not null default false;

create index if not exists subscriptions_pending_provider_idx
  on public.subscriptions (pending_provider_subscription_id)
  where pending_provider_subscription_id is not null;

create index if not exists payment_events_org_idx on public.payment_events (org_id, created_at desc);
