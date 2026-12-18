-- migrate:up
-- The service mints each id as a UUIDv7 before the insert, so the column has no default, per ADR-0003.
-- A money amount is numeric(19,4) with its currency: four decimals cover every ISO 4217 minor unit, per ADR-0300.
create table charges (
  id uuid primary key,
  order_id uuid not null,
  amount numeric(19, 4) not null,
  currency text not null,
  status text not null check (status in ('pending', 'settled', 'failed', 'refunded')),
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  constraint charges_amount_positive check (amount > 0),
  constraint charges_currency_iso4217 check (currency ~ '^[A-Z]{3}$')
);

comment on column charges.amount is 'pii:none';
comment on column charges.currency is 'pii:none';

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

drop table charges;
