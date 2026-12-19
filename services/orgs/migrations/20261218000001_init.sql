-- migrate:up
-- The service mints each id as a UUIDv7 before the insert, so the column has no default, per ADR-0003.
create table orgs (
  id uuid primary key,
  name text not null,
  created_at timestamptz not null default now()
);

create table org_members (
  org_id uuid not null references orgs(id) on delete cascade,
  user_id text not null,
  role text not null check (role in ('admin', 'member')),
  primary key (org_id, user_id)
);

-- Erasure, export, and the retention sweep find the memberships of a subject by user, per ADR-0300. The primary key
-- starts with `org_id`, so it does not serve that lookup.
create index org_members_user on org_members (user_id);

-- user_id is the Kratos identity of a person, per ADR-0304. It is pseudonymous, and it still resolves to a person, so
-- erasure and DSAR must reach it, per ADR-0300.
comment on column org_members.user_id is 'pii:identifier';
comment on column orgs.name is 'pii:none';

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

drop table org_members;
drop table orgs;
