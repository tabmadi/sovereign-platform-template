//go:build integration

package store

import (
	"bytes"
	"context"
	"os"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
)

// checkViolation is the SQLSTATE of a broken check constraint.
const (
	checkViolation = "23514"
	euro           = "EUR"
	lamp           = "Lamp"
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

// CAT-003, CAT-004, and CAT-005 at the schema: a product is created, renamed, and deleted, and the list follows.
func TestProductLifecycle(t *testing.T) {
	t.Parallel()
	q, ctx := queries(t, "CATALOG_TEST_DATABASE_URL")
	id := newID()

	_, err := q.CreateProduct(ctx, CreateProductParams{ID: id, Name: lamp, Price: amount(t, "19.9900"), Currency: euro})
	require.NoError(t, err)

	_, err = q.UpdateProduct(
		ctx,
		UpdateProductParams{ID: id, Name: "Desk lamp", Price: amount(t, "21.5000"), Currency: euro},
	)
	require.NoError(t, err)
	got, err := q.GetProduct(ctx, id)
	require.NoError(t, err)
	require.Equal(t, "Desk lamp", got.Name)

	require.NoError(t, q.DeleteProduct(ctx, id))
	list, err := q.ListProducts(ctx, ListProductsParams{PageSize: 1000})
	require.NoError(t, err)
	for _, p := range list {
		require.NotEqual(t, id, p.ID)
	}
}

// A page starts below its cursor and runs newest first, per ADR-0303. Other tests write in parallel, so this checks the
// order and the bound, not the exact rows.
func TestListProductsKeyset(t *testing.T) {
	t.Parallel()
	q, ctx := queries(t, "CATALOG_TEST_DATABASE_URL")

	ids := make([]pgtype.UUID, 3)
	for i := range ids {
		ids[i] = pgtype.UUID{Bytes: uuid.Must(uuid.NewV7()), Valid: true}
	}
	for _, id := range ids {
		_, err := q.CreateProduct(ctx, CreateProductParams{ID: id, Name: lamp, Price: amount(t, "1"), Currency: euro})
		require.NoError(t, err)
	}
	page, err := q.ListProducts(ctx, ListProductsParams{After: ids[2], PageSize: 2})
	require.NoError(t, err)
	require.Len(t, page, 2)
	require.Equal(t, -1, bytes.Compare(page[1].ID.Bytes[:], page[0].ID.Bytes[:]), "newest first")
	require.Equal(t, -1, bytes.Compare(page[0].ID.Bytes[:], ids[2].Bytes[:]), "below the cursor")
}

// The money constraints of ADR-0300: no negative price, and a three-letter ISO 4217 currency.
func TestProductMoneyConstraints(t *testing.T) {
	t.Parallel()
	q, ctx := queries(t, "CATALOG_TEST_DATABASE_URL")

	_, err := q.CreateProduct(ctx, CreateProductParams{ID: newID(), Name: lamp, Price: amount(t, "-1"), Currency: euro})
	requireCode(t, err, checkViolation)
	_, err = q.CreateProduct(ctx, CreateProductParams{ID: newID(), Name: lamp, Price: amount(t, "1"), Currency: "eur"})
	requireCode(t, err, checkViolation)
}
