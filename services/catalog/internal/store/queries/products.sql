-- name: ListProducts :many
-- One page, newest first, per ADR-0303. The id is a UUIDv7, so its order is the order of creation.
select
  id,
  name,
  price,
  currency
from products
where sqlc.narg(after)::uuid is null or id < sqlc.narg(after)::uuid
order by id desc
limit sqlc.arg(page_size)::bigint;

-- name: GetProduct :one
select
  id,
  name,
  price,
  currency
from products
where id = $1;

-- name: CreateProduct :one
insert into products (id, name, price, currency)
values ($1, $2, $3, $4)
returning id, name, price, currency;

-- name: UpdateProduct :one
update products set name = $2, price = $3, currency = $4
where id = $1
returning id, name, price, currency;

-- name: DeleteProduct :exec
delete from products where id = $1;
