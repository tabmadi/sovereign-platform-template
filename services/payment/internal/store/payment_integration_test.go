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

// checkViolation is the SQLSTATE of a broken check constraint, and uniqueViolation of a broken unique index.
const (
	checkViolation  = "23514"
	uniqueViolation = "23505"
)

func newID() pgtype.UUID {
	return pgtype.UUID{Bytes: uuid.New(), Valid: true}
}

func amount(t *testing.T, text string) pgtype.Numeric {
	t.Helper()
	var n pgtype.Numeric
	require.NoError(t, n.Scan(text))
	return n
}

func queries(t *testing.T, variable string) (*Queries, context.Context) {
	t.Helper()
	url := os.Getenv(variable)
	if url == "" {
		t.Fatalf("%s is not set. Run just test-integration", variable)
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	require.NoError(t, err)
	t.Cleanup(pool.Close)
	return New(pool), ctx
}

func requireCode(t *testing.T, err error, code string) {
	t.Helper()
	var pgErr *pgconn.PgError
	require.ErrorAs(t, err, &pgErr)
	require.Equal(t, code, pgErr.Code)
}

func charge(t *testing.T, key, text string) CreateChargeParams {
	t.Helper()
	return CreateChargeParams{ID: newID(), OrderID: newID(), Amount: amount(t, text), Currency: "EUR", IdempotencyKey: key}
}

// PAY-002 at the schema: a zero amount is refused even when a handler lets it through.
func TestChargeAmountIsPositive(t *testing.T) {
	t.Parallel()
	q, ctx := queries(t, "PAYMENT_TEST_DATABASE_URL")
	_, err := q.CreateCharge(ctx, charge(t, uuid.NewString(), "0"))
	requireCode(t, err, checkViolation)
}

// A retried charge carries the same key, so the unique index refuses a second charge, and the key finds the first.
func TestRepeatedChargeKey(t *testing.T) {
	t.Parallel()
	q, ctx := queries(t, "PAYMENT_TEST_DATABASE_URL")
	key := uuid.NewString()

	first, err := q.CreateCharge(ctx, charge(t, key, "10"))
	require.NoError(t, err)
	_, err = q.CreateCharge(ctx, charge(t, key, "10"))
	requireCode(t, err, uniqueViolation)

	found, err := q.GetByIdempotencyKey(ctx, key)
	require.NoError(t, err)
	require.Equal(t, first.ID, found.ID)
}

// PAY-011 at the schema: a status outside the lifecycle is refused.
func TestChargeStatusIsClosed(t *testing.T) {
	t.Parallel()
	q, ctx := queries(t, "PAYMENT_TEST_DATABASE_URL")
	c, err := q.CreateCharge(ctx, charge(t, uuid.NewString(), "10"))
	require.NoError(t, err)
	err = q.UpdateChargeStatus(ctx, UpdateChargeStatusParams{ID: c.ID, Status: "lost"})
	requireCode(t, err, checkViolation)
}
