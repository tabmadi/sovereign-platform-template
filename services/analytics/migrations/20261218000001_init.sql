-- migrate:up
-- The analytics store, per ADR-0700. It is a PII store by definition. Every row
-- carries a session id, and an authenticated visitor's rows carry an identity id.
-- So it is treated as a PII store.
--
-- Partitioned by month on `occurred_at`. Retention here drops a partition and does
-- not delete rows, per ADR-0301. A delete of a month's events from a single table
-- rewrites the table. An expensive retention job gets postponed.
create table events (
  id uuid not null,
  -- The Faro session id. It joins a funnel step to the exception and the RUM log
  -- from the same visit. It is pseudonymous, but it still resolves to a person
  -- through the consent record below, so erasure must reach it.
  session_id text not null,
  -- Present only when the visitor is authenticated. Null is the common case and is
  -- not a defect, because most of a funnel happens before anyone signs in.
  identity_id text,
  -- The reserved namespace that ADR-0700 gives marketing events. It is stored with no
  -- prefix. The collector uses the prefix to ROUTE them, and it is not part of the name.
  name text not null,
  -- The event's own fields. They are jsonb, because a funnel gains steps faster than
  -- someone can write a migration. The emitting wrapper constrains them, not the
  -- column.
  properties jsonb not null default '{}'::jsonb,
  -- A parsed class: `mobile`, `desktop`, or `tablet`. It is never the user-agent
  -- string, which is a fingerprinting surface. Ingest reduces it, so the raw value
  -- never reaches this table.
  device_class text not null default 'unknown',
  occurred_at timestamptz not null,
  created_at timestamptz not null default now()
) partition by range (occurred_at);

-- The primary key includes the partition key, because Postgres requires it. The
-- order puts `occurred_at` first, so a range scan over a window follows the
-- index's natural direction.
create unique index events_pkey on events (occurred_at, id);
create index events_session on events (session_id, occurred_at);
create index events_name on events (name, occurred_at);

-- The consent record, per ADR-0700 and GDPR Art. 7(1). It makes consent
-- DEMONSTRABLE later. So it carries the version of the purpose text shown and the
-- source of the signal, not a bare boolean.
create table consent (
  session_id text primary key,
  identity_id text,
  -- `granted`, `withdrawn`, or `refused`. Withdrawal is a state and not a deletion.
  -- Erasing the record would erase the evidence that consent was once given, and
  -- then nobody could prove it.
  state text not null check (state in ('granted', 'withdrawn', 'refused')),
  -- The version of the purpose text that the visitor saw. Consent is to a stated
  -- purpose, so a changed purpose is a new consent and not a continuing one.
  purpose_version text not null,
  -- How the signal arrived: `control` for the on-page control, `gpc` for a Global
  -- Privacy Control header. A `gpc` row is a refusal with no prompt.
  source text not null check (source in ('control', 'gpc')),
  decided_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Every column has a class, per ADR-0301 and ADR-0700. In the analytics store, a
-- claim of no personal data would be false for the whole table. So each column
-- states its class, and the columns with no personal data say so explicitly.
comment on column events.session_id is 'pii:identifier';
comment on column events.identity_id is 'pii:identifier';
-- The event's own fields. First-party code writes a funnel step's properties, and
-- they must not carry personal data. But the column cannot enforce that, and a
-- field that a caller fills can hold anything.
comment on column events.properties is 'pii:free_text';
-- A class, not a user agent. It is tagged `device` because it comes from a user
-- agent, and an erasure request needs to know that.
comment on column events.device_class is 'pii:device';
comment on column events.name is 'pii:none';

comment on column consent.session_id is 'pii:identifier';
comment on column consent.identity_id is 'pii:identifier';
comment on column consent.state is 'pii:none';
comment on column consent.purpose_version is 'pii:none';
comment on column consent.source is 'pii:none';

-- The funnel rollup, per ADR-0700 and ADR-0302.
--
-- A funnel question asks, for example, how many sessions that saw the product page
-- reached checkout. The answer needs a scan of every event in the window and an
-- order of each session's steps. That scan is cheap for a week of events and too
-- slow for a year, and the panel is interactive. So a schedule computes the answer
-- and stores it here. The panel reads a table whose row count grows with
-- FUNNELS × STEPS × BUCKETS, not with traffic.
--
-- Unlike `events`, this table is NOT partitioned, on purpose. A rollup row per funnel
-- step per day is a few thousand rows a year. Partitions make retention cheap, but
-- retention on this table already costs nothing.
create table funnel_rollup (
  -- The funnel's id from infra/analytics/funnels.yaml. It is not a foreign key. The
  -- definitions are committed configuration and not a table, so the database cannot
  -- check that the funnel exists. A rollup for a deleted funnel is history. Dropping
  -- it on the next pass would erase the record that the funnel ever ran.
  funnel text not null,
  -- The step's position, from zero. Order is the purpose of a funnel, and an index
  -- stays valid when a step is renamed.
  step_index integer not null,
  -- The event name that this step counts. It is denormalised, so a rollup row is
  -- readable without the definition file.
  step_name text not null,
  -- The bucket that this row covers: its start, half-open to the next bucket.
  bucket_start timestamptz not null,
  bucket_end timestamptz not null,
  -- Sessions that reached this step IN ORDER. Each reached every earlier step first,
  -- at or before this one. A session that opens checkout from a bookmark has not
  -- traversed the funnel. Counting it would make every funnel look flat.
  sessions bigint not null,
  computed_at timestamptz not null default now(),

  -- One row per funnel, step, and bucket. A recompute REPLACES a bucket, so the pass
  -- is safe to run again over a window that is still filling.
  primary key (funnel, bucket_start, step_index)
);

-- The panel's read: one funnel over a range of buckets, in step order.
create index funnel_rollup_lookup on funnel_rollup (funnel, bucket_start desc, step_index);

-- Every column has a class, per ADR-0301. A rollup is an AGGREGATE. Its smallest
-- unit is a session count, never a session. So every column here is `pii:none`.
-- The explicit tag shows that someone classified the column and found no personal data.
--
-- For the same reason, the rollup stays after an erasure. `EraseSubject` removes a
-- subject's events. It does not change these counts and does not need to, because a
-- count of sessions is not a record about any session. A rollup with session ids
-- would need a walk, and erasure would rewrite every bucket that had the subject.
comment on column funnel_rollup.funnel is 'pii:none';
comment on column funnel_rollup.step_index is 'pii:none';
comment on column funnel_rollup.step_name is 'pii:none';
comment on column funnel_rollup.bucket_start is 'pii:none';
comment on column funnel_rollup.bucket_end is 'pii:none';
comment on column funnel_rollup.sessions is 'pii:none';
comment on column funnel_rollup.computed_at is 'pii:none';

-- `events` is partitioned by month, and a partitioned table with no partition refuses every insert. The retention
-- endpoint creates each month ahead of time and drops the expired ones, per ADR-0301. The init creates the
-- current and the next month, so the store accepts events from its first deploy.
--
-- The default partition takes an event outside every monthly range, such as one from a client with a wrong clock.
-- Without it, that event would fail the whole batch.
create table events_default partition of events default;

do $$
declare
  first_month date := date_trunc('month', now() at time zone 'UTC')::date;
  offset_month integer;
  month_start date;
begin
  for offset_month in 0..1 loop
    month_start := (first_month + make_interval(months => offset_month))::date;
    -- Bounds in UTC, the same as the retention endpoint writes them, whatever the session's time zone.
    execute format(
      'create table if not exists %I partition of events for values from (%L) to (%L)',
      'events_' || to_char(month_start, 'YYYY_MM'),
      month_start::timestamp at time zone 'UTC',
      (month_start + interval '1 month')::timestamp at time zone 'UTC'
    );
  end loop;
end
$$;

-- Erasure, export, and the retention sweep find a subject by identity, so each needs an index on it.
create index events_identity on events (identity_id) where identity_id is not null;
create index consent_identity on consent (identity_id) where identity_id is not null;

-- The read-only inspector role, per ADR-0401, the same grant as every other service. pgweb and the source side of
-- restore verification log in as `readonly`, and without this grant neither sees a table here.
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

drop index consent_identity;
drop index events_identity;

do $$
declare
  part regclass;
begin
  for part in select inhrelid::regclass from pg_inherits where inhparent = 'events'::regclass loop
    execute format('drop table %s', part);
  end loop;
end
$$;

drop table funnel_rollup;

comment on column events.session_id is null;
comment on column events.identity_id is null;
comment on column events.properties is null;
comment on column events.device_class is null;
comment on column events.name is null;
comment on column consent.session_id is null;
comment on column consent.identity_id is null;
comment on column consent.state is null;
comment on column consent.purpose_version is null;
comment on column consent.source is null;

drop table consent;
drop table events;
