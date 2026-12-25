// Package paging holds the cursor paging that every list follows, per ADR-0303.
package paging

import (
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/tabmadi/sovereign-platform-template/libs/go/apierr"
	"github.com/tabmadi/sovereign-platform-template/libs/go/id"
)

// DefaultLimit is the page size when the caller names none. The shared `limit` parameter caps it at 100.
const DefaultLimit = 20

// Fetch is the row count that a list query asks for: one more than the page, so the extra row shows that a next page
// exists.
func Fetch(limit int) int64 { return int64(limit) + 1 }

// Rows cuts the rows of a query that asked for Fetch(limit) to one page, and reports whether a next page exists.
func Rows[T any](rows []T, limit int) ([]T, bool) {
	if len(rows) > limit {
		return rows[:limit], true
	}
	return rows, false
}

// After turns a cursor into the key that the page starts below. The cursor is the identifier of the last item of the
// page before. An empty cursor is the first page, and it gives a key that is not valid.
func After(prefix, cursor string) (pgtype.UUID, error) {
	if cursor == "" {
		return pgtype.UUID{}, nil
	}
	parsed, err := id.Parse(prefix, cursor)
	if err != nil {
		return pgtype.UUID{}, apierr.BadRequest("malformed cursor")
	}
	return pgtype.UUID{Bytes: parsed.UUID(), Valid: true}, nil
}
