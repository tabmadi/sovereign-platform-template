package paging

import (
	"errors"
	"net/http"
	"testing"

	"github.com/tabmadi/sovereign-platform-template/libs/go/apierr"
	"github.com/tabmadi/sovereign-platform-template/libs/go/id"
)

func TestRows(t *testing.T) {
	t.Parallel()
	page, more := Rows([]int{1, 2, 3}, 2)
	if len(page) != 2 || !more {
		t.Fatalf("a full fetch: got %v, more %v", page, more)
	}
	page, more = Rows([]int{1, 2}, 2)
	if len(page) != 2 || more {
		t.Fatalf("the last page: got %v, more %v", page, more)
	}
	if Fetch(20) != 21 {
		t.Fatalf("Fetch asks for one extra row")
	}
}

func TestAfter(t *testing.T) {
	t.Parallel()
	key, err := After("order", "")
	if err != nil || key.Valid {
		t.Fatalf("an empty cursor is the first page: %v %v", key, err)
	}
	minted := id.MustNew("order")
	key, err = After("order", minted.String())
	if err != nil || !key.Valid || key.Bytes != minted.UUID() {
		t.Fatalf("a cursor round-trips: %v %v", key, err)
	}
	_, err = After("order", "product_01kztmx9e0fq1r13w5d1aerqw6")
	var problem *apierr.Error
	if !errors.As(err, &problem) || problem.Status != http.StatusBadRequest {
		t.Fatalf("a cursor of another type is a 400: %v", err)
	}
}
