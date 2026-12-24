package handlers

import (
	"context"
	"errors"
	"testing"

	"github.com/tabmadi/sovereign-platform-template/libs/go/apierr"
	"github.com/tabmadi/sovereign-platform-template/libs/go/authmw"
	"github.com/tabmadi/sovereign-platform-template/libs/go/authz"
	catalog "github.com/tabmadi/sovereign-platform-template/libs/go/sdks/catalog"
)

// fakeChecker stands in for the OpenFGA Checker, so a test can run the authz
// gate without a cluster, per ADR-0304.
type fakeChecker struct {
	allowed bool
	err     error
}

func (f fakeChecker) Allowed(context.Context, string, string, string) (bool, error) {
	return f.allowed, f.err
}

// CreateProduct is operator-gated with `x-audience: internal`, per ADR-0303. The
// gate rejects before any DB access, so a nil store works for these cases.
func TestCreateProductAuthz(t *testing.T) {
	t.Parallel()
	req := &catalog.ProductInput{Name: "widget", Price: catalog.Money{Amount: "1.00", Currency: "EUR"}}

	tests := []struct {
		name    string
		authed  bool
		checker authz.Checker
		want    int
	}{
		{"CAT-001 anonymous is unauthorized", false, fakeChecker{}, 401},
		{"CAT-001 non-operator is forbidden", true, fakeChecker{allowed: false}, 403},
		{"CAT-001 checker failure is internal", true, fakeChecker{err: errors.New("openfga down")}, 500},
	}
	for _, tc := range tests {
		t.Run(
			tc.name,
			func(t *testing.T) {
				t.Parallel()
				ctx := context.Background()
				if tc.authed {
					ctx = authmw.NewContext(ctx, &authmw.Principal{UserID: "alice"})
				}
				h := &Handlers{checker: tc.checker}
				_, err := h.CreateProduct(ctx, req, catalog.CreateProductParams{})
				e, ok := apierr.Resolved(t.Context(), err), err != nil
				if !ok {
					t.Fatalf("want *apierr.Error, got %v", err)
				}
				if e.Status != tc.want {
					t.Fatalf("status = %d, want %d", e.Status, tc.want)
				}
			},
		)
	}
}

// UpdateProduct and DeleteProduct run the same operator gate as CreateProduct, per
// ADR-0302. It runs before any DB access, so a nil store works for these cases.
func TestWriteAuthz(t *testing.T) {
	t.Parallel()
	input := &catalog.ProductInput{Name: "widget", Price: catalog.Money{Amount: "1.00", Currency: "EUR"}}

	writes := map[string]func(context.Context, *Handlers) error{
		"UpdateProduct": func(ctx context.Context, h *Handlers) error {
			_, err := h.UpdateProduct(ctx, input, catalog.UpdateProductParams{})
			return err
		},
		"DeleteProduct": func(ctx context.Context, h *Handlers) error {
			return h.DeleteProduct(ctx, catalog.DeleteProductParams{})
		},
	}
	cases := []struct {
		name    string
		authed  bool
		checker authz.Checker
		want    int
	}{
		{"CAT-002 anonymous is unauthorized", false, fakeChecker{}, 401},
		{"CAT-002 non-operator is forbidden", true, fakeChecker{allowed: false}, 403},
		{"CAT-002 checker failure is internal", true, fakeChecker{err: errors.New("openfga down")}, 500},
	}
	for name, call := range writes {
		for _, tc := range cases {
			t.Run(
				name+"/"+tc.name,
				func(t *testing.T) {
					t.Parallel()
					ctx := context.Background()
					if tc.authed {
						ctx = authmw.NewContext(ctx, &authmw.Principal{UserID: "alice"})
					}
					err := call(ctx, &Handlers{checker: tc.checker})
					e, ok := apierr.Resolved(t.Context(), err), err != nil
					if !ok {
						t.Fatalf("want *apierr.Error, got %v", err)
					}
					if e.Status != tc.want {
						t.Fatalf("status = %d, want %d", e.Status, tc.want)
					}
				},
			)
		}
	}
}
