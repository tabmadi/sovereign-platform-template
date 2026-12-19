-- migrate:up
-- The service mints each id as a UUIDv7 before the insert, so the column has no default, per ADR-0003.
-- A money amount is numeric(19,4) with its currency: four decimals cover every ISO 4217 minor unit, per ADR-0300.
-- owner_id and org_id record the buyer and the org, so the OpenFGA tuples can be rebuilt from this table, per ADR-0304.
-- A retried checkout carries the same idempotency key, so the unique index stops a second order, per ADR-0003.
create table orders (
  id uuid primary key,
  product_id uuid not null,
  quantity integer not null check (quantity > 0),
  total numeric(19, 4) not null,
  currency text not null,
  status text not null check (status in ('pending', 'confirmed', 'failed', 'cancelled')),
  owner_id text not null,
  org_id uuid not null,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  constraint orders_total_nonnegative check (total >= 0),
  constraint orders_currency_iso4217 check (currency ~ '^[A-Z]{3}$')
);

create unique index orders_idempotency_key_idx on orders (idempotency_key);

-- Erasure, export, and the retention sweep find the orders of a subject by owner, per ADR-0300.
create index orders_owner on orders (owner_id);

comment on column orders.owner_id is 'pii:identifier';
comment on column orders.org_id is 'pii:none';
comment on column orders.idempotency_key is 'pii:none';
comment on column orders.total is 'pii:none';
comment on column orders.currency is 'pii:none';

-- The read-only inspector role reads every table, per ADR-0401. The role exists once per cluster, so the grant runs
-- only where it exists. The default privileges cover the tables that later migrations add.
do $$
begin
  if exists (select from pg_roles where rolname = 'readonly') then
    execute 'grant usage on schema public to readonly';
    execute 'grant select on all tables in schema public to readonly';
    execute 'alter default privileges in schema public grant select on tables to readonly';
  end if;
end
$$;

-- migrate:down
do $$
begin
  if exists (select from pg_roles where rolname = 'readonly') then
    execute 'alter default privileges in schema public revoke select on tables from readonly';
    execute 'revoke select on all tables in schema public from readonly';
    execute 'revoke usage on schema public from readonly';
  end if;
end
$$;

drop table orders;
