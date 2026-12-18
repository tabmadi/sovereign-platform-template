//go:build integration

package store

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
)

func queries(t *testing.T) (*Queries, context.Context) {
	t.Helper()
	url := os.Getenv("ANALYTICS_TEST_DATABASE_URL")
	if url == "" {
		t.Fatal("ANALYTICS_TEST_DATABASE_URL is not set. Run just test-integration")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	require.NoError(t, err)
	t.Cleanup(pool.Close)
	return New(pool), ctx
}

// The init creates the partition of the current month, so an event of now is stored, per ADR-0301 and ANL-012.
// Erasure then reaches every event and consent of the identity, and an export of the identity is empty.
func TestEraseSubjectAnalytics(t *testing.T) {
	t.Parallel()
	q, ctx := queries(t)
	identity := pgtype.Text{String: "user-" + uuid.NewString(), Valid: true}
	session := "session-" + uuid.NewString()

	_, err := q.UpsertConsent(
		ctx,
		UpsertConsentParams{
			SessionID:      session,
			IdentityID:     identity,
			State:          "granted",
			PurposeVersion: "1",
			Source:         "control",
		},
	)
	require.NoError(t, err)
	err = q.InsertEvent(
		ctx,
		InsertEventParams{
			ID:          pgtype.UUID{Bytes: uuid.New(), Valid: true},
			SessionID:   session,
			IdentityID:  identity,
			Name:        "checkout",
			Properties:  []byte("{}"),
			DeviceClass: "desktop",
			OccurredAt:  pgtype.Timestamptz{Time: time.Now(), Valid: true},
		},
	)
	require.NoError(t, err)

	erased, err := q.EraseSubjectAnalytics(
		ctx,
		EraseSubjectAnalyticsParams{IdentityID: identity.String, Pseudonym: "erased-" + uuid.NewString()},
	)
	require.NoError(t, err)
	require.EqualValues(t, 1, erased.Events)
	require.EqualValues(t, 1, erased.Consents)

	events, err := q.ExportSubjectEvents(ctx, identity.String)
	require.NoError(t, err)
	require.Empty(t, events)
	consent, err := q.ExportSubjectConsent(ctx, identity.String)
	require.NoError(t, err)
	require.Empty(t, consent)
}
