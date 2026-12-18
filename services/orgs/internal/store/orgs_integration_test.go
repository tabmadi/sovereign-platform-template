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

// checkViolation is the SQLSTATE of a broken check constraint.
const checkViolation = "23514"

func newID() pgtype.UUID {
	return pgtype.UUID{Bytes: uuid.New(), Valid: true}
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

// Erasure, per ADR-0301: the memberships of a subject move to a pseudonym, and an export of the old identity is empty.
func TestEraseSubjectMemberships(t *testing.T) {
	t.Parallel()
	q, ctx := queries(t, "ORGS_TEST_DATABASE_URL")
	org := newID()
	user := "user-" + uuid.NewString()

	_, err := q.CreateOrg(ctx, CreateOrgParams{ID: org, Name: "Acme"})
	require.NoError(t, err)
	require.NoError(t, q.AddMember(ctx, AddMemberParams{OrgID: org, UserID: user, Role: "admin"}))

	before, err := q.ExportSubjectMemberships(ctx, user)
	require.NoError(t, err)
	require.Len(t, before, 1)

	erased, err := q.EraseSubjectMemberships(
		ctx,
		EraseSubjectMembershipsParams{Pseudonym: "erased-" + uuid.NewString(), IdentityID: user},
	)
	require.NoError(t, err)
	require.EqualValues(t, 1, erased)

	after, err := q.ExportSubjectMemberships(ctx, user)
	require.NoError(t, err)
	require.Empty(t, after)
}

// A member has a role in the closed set of ADR-0304.
func TestMemberRoleIsClosed(t *testing.T) {
	t.Parallel()
	q, ctx := queries(t, "ORGS_TEST_DATABASE_URL")
	org := newID()
	_, err := q.CreateOrg(ctx, CreateOrgParams{ID: org, Name: "Acme"})
	require.NoError(t, err)
	err = q.AddMember(ctx, AddMemberParams{OrgID: org, UserID: "user-" + uuid.NewString(), Role: "owner"})
	requireCode(t, err, checkViolation)
}
