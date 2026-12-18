-- migrate:up
-- The service mints each id as a UUIDv7 before the insert, so the column has no default, per ADR-0003.
create table items (
  id uuid primary key,
  name text not null,
  created_at timestamptz not null default now()
);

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

drop table items;
