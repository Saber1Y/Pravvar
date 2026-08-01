-- @pravvar/policy-store — migration 002: Prava mandates.
--
-- The owner approves a merchant-scoped mandate once in the Prava iframe; the resulting mandate id
-- is persisted here so the scout agent can charge against it without a passkey per purchase.
--
-- RLS is enabled without public policies: service-role only, like every other table.

create table if not exists public.mandates (
  id              text primary key default gen_random_uuid()::text,
  customer_id     text not null,
  mandate_id      text not null unique,
  merchant_name   text not null default '',
  merchant_scope  text not null default 'listed',
  approved_amount numeric not null,
  currency        text not null default 'USD',
  status          text not null default 'active',
  session_id      text,
  created_at      timestamptz not null default now()
);

create index if not exists mandates_customer_idx on public.mandates (customer_id, created_at desc);

alter table public.mandates enable row level security;
