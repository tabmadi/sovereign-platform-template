//go:build integration

package store

import (
	"context"
	"os"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
)

// uniqueViolation is the SQLSTATE of a broken unique index.
const uniqueViolation = "23505"

func newID() pgtype.UUID {
	return pgtype.UUID{Bytes: uuid.New(), Valid: true}
}

// ORD-004 at the schema: the unique index refuses a second order for one key, and the key finds the first order.
func TestRepeatedIdempotencyKey(t *testing.T) {
	t.Parallel()
	url := os.Getenv("ORDERS_TEST_DATABASE_URL")
	if url == "" {
		t.Fatal("ORDERS_TEST_DATABASE_URL is not set. Run just test-integration")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	require.NoError(t, err)
	t.Cleanup(pool.Close)
	q := New(pool)
	key := pgtype.Text{String: uuid.NewString(), Valid: true}
	order := func() CreateOrderParams {
		return CreateOrderParams{
			ID:             newID(),
			ProductID:      newID(),
			Quantity:       1,
			Currency:       "EUR",
			OwnerID:        pgtype.Text{String: "user-ord-004", Valid: true},
			OrgID:          newID(),
			IdempotencyKey: key,
		}
	}

	first, err := q.CreateOrder(ctx, order())
	require.NoError(t, err)
	_, err = q.CreateOrder(ctx, order())
	var pgErr *pgconn.PgError
	require.ErrorAs(t, err, &pgErr)
	require.Equal(t, uniqueViolation, pgErr.Code)

	found, err := q.GetOrderByIdempotencyKey(ctx, key)
	require.NoError(t, err)
	require.Equal(t, first.ID, found.ID)
}
