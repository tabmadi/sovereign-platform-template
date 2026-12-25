-- name: ListItems :many
-- One page, newest first, per ADR-0303. The id is a UUIDv7, so its order is the order of creation.
select
  id,
  name,
  created_at
from items
where sqlc.narg(after)::uuid is null or id < sqlc.narg(after)::uuid
order by id desc
limit sqlc.arg(page_size)::bigint;

-- name: CreateItem :one
insert into items (id, name) values ($1, $2) returning id, name, created_at;
