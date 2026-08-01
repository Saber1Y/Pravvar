-- @pravvar/policy-store schema — Supabase Postgres (free tier).
--
-- Run this in the Supabase SQL editor (Dashboard → SQL → New query) once per project.
-- The policy engine is pure; this schema is what makes a purchase durable:
--   policies    — the active-policy records the engine reads.
--   commitments — one immutable row per APPROVED purchase; the ledger window
--                 (budget, duplicate/cooldown clocks, replay nonces, rate) is a
--                 pure projection of this table.
--   proposals   — the scout agent's discovered candidates + the decision on them.
--   receipts    — the durable audit record linking proposal, decision, and Prava session.
--
-- RLS is enabled on every table WITHOUT public policies: access is service-role-only
-- (service_role bypasses RLS), so no privileged operation ever touches the anon key.
-- Env keys used server-side: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.

create extension if not exists "pgcrypto";

create table if not exists public.policies (
  id          text primary key,
  agent_id    text not null,
  owner_id    text not null,
  name        text not null default '',
  version     integer not null default 1,
  status      text not null default 'ACTIVE'
              check (status in ('ACTIVE', 'PAUSED', 'REVOKED', 'EXPIRED')),
  rules       jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists policies_agent_idx on public.policies (agent_id);

alter table public.policies enable row level security;

create table if not exists public.commitments (
  intent_hash     text primary key,
  policy_id       text not null references public.policies (id) on delete cascade,
  proposal_id     text not null,
  task_hash       text not null,
  product_hash    text not null,
  merchant_domain text not null,
  category        text not null,
  amount_minor    bigint not null,
  currency        text not null default 'USD',
  intent          jsonb not null,
  decision        jsonb not null,
  committed_at    timestamptz not null default now()
);

-- The ledger window reads all scan this table by (policy_id, committed_at).
create index if not exists commitments_policy_time_idx
  on public.commitments (policy_id, committed_at);
create index if not exists commitments_policy_merchant_idx
  on public.commitments (policy_id, merchant_domain, committed_at);

alter table public.commitments enable row level security;

create table if not exists public.proposals (
  id              text primary key,
  request         text not null,
  agent_id        text not null,
  products        jsonb not null default '[]',
  selected        jsonb,
  intent          jsonb,
  decision        jsonb,
  status          text not null default 'DRAFT',
  agent_reasoning text,
  created_at      timestamptz not null default now()
);

create index if not exists proposals_agent_idx
  on public.proposals (agent_id, created_at desc);

alter table public.proposals enable row level security;

create table if not exists public.receipts (
  receipt_id  text primary key,
  proposal_id text not null references public.proposals (id) on delete cascade,
  intent_hash text not null,
  intent      jsonb not null,
  decision    jsonb not null,
  prava       jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists receipts_proposal_idx on public.receipts (proposal_id);
create index if not exists receipts_created_idx on public.receipts (created_at desc);

alter table public.receipts enable row level security;
