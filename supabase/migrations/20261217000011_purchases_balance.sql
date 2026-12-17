-- =============================================================================
-- KIOSKO NEXUS — 0011 Saldo pendiente de las compras
-- =============================================================================
-- Columna calculada para filtrar y sumar lo que se le debe a cada proveedor
-- sin traer todas las compras. Una compra cancelada no tiene saldo.
-- =============================================================================

alter table public.purchases
  add column balance numeric(14,2) generated always as (case when status = 'cancelled' then 0 else total - paid_amount end) stored;

create index purchases_pending_idx on public.purchases (org_id, supplier_id) where balance > 0;
