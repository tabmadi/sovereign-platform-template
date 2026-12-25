// Package handlers implement the ogen-generated catalog.Handler interface, per ADR-0303.
package handlers

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.opentelemetry.io/otel/metric"

	"github.com/tabmadi/sovereign-platform-template/libs/go/apierr"
	"github.com/tabmadi/sovereign-platform-template/libs/go/authmw"
	"github.com/tabmadi/sovereign-platform-template/libs/go/authz"
	"github.com/tabmadi/sovereign-platform-template/libs/go/id"
	"github.com/tabmadi/sovereign-platform-template/libs/go/money"
	"github.com/tabmadi/sovereign-platform-template/libs/go/observability"
	"github.com/tabmadi/sovereign-platform-template/libs/go/paging"
	"github.com/tabmadi/sovereign-platform-template/libs/go/sdks/catalog"
	"github.com/tabmadi/sovereign-platform-template/services/catalog/internal/store"
)

type Handlers struct {
	q               store.Querier
	checker         authz.Checker
	productsCreated metric.Int64Counter
}

func New(db *pgxpool.Pool, checker authz.Checker) *Handlers {
	return &Handlers{
		q:               store.New(db),
		checker:         checker,
		productsCreated: observability.Counter("catalog.products_created"),
	}
}

var _ catalog.Handler = (*Handlers)(nil)

// productID and storedID are the transport boundary, per ADR-0003. The column holds a bare uuid, and the wire
// carries `product_` and the base32 form. storedID returns an error, because the client sends the value. productID
// panics only on a malformed literal prefix, per id.MustFrom.
func productID(u pgtype.UUID) catalog.ProductId {
	return catalog.ProductId(id.MustFrom("product", uuid.UUID(u.Bytes)).String())
}

// mintID is where an identifier enters the system, per ADR-0003. The service holds it
// before the insert and does not read it back from a column default. So a failed
// write still has an identifier to log and to name in the failure.
func mintID() (pgtype.UUID, error) {
	v, err := id.New("product")
	if err != nil {
		return pgtype.UUID{}, fmt.Errorf("mint id: %w", err)
	}
	return pgtype.UUID{Bytes: v.UUID(), Valid: true}, nil
}

// wirePrice goes through money.Amount and does not format the numeric directly. So the wire value is the same as the
// shared type produces everywhere else, per ADR-0300.
func wirePrice(price pgtype.Numeric, currency string) (catalog.Money, error) {
	raw, err := price.Value()
	if err != nil {
		return catalog.Money{}, fmt.Errorf("wire price: %w", err)
	}
	text, ok := raw.(string)
	if !ok {
		return catalog.Money{}, errors.New("price is not a numeric")
	}
	amount, err := money.Parse(text, currency)
	if err != nil {
		return catalog.Money{}, fmt.Errorf("wire price: %w", err)
	}
	return catalog.Money{Amount: amount.String(), Currency: amount.Currency()}, nil
}

// storedPrice is the inverse, and it validates. An amount that the shared type refuses
// is a bad request and not a 500, because the client sent it.
func storedPrice(m catalog.Money) (pgtype.Numeric, string, error) {
	amount, err := money.Parse(m.Amount, m.Currency)
	if err != nil {
		return pgtype.Numeric{}, "", apierr.BadRequest(err.Error())
	}
	var price pgtype.Numeric
	err = price.Scan(amount.String())
	if err != nil {
		return pgtype.Numeric{}, "", fmt.Errorf("stored price: %w", err)
	}
	return price, amount.Currency(), nil
}

func storedID(v catalog.ProductId) (pgtype.UUID, error) {
	parsed, err := id.Parse("product", string(v))
	if err != nil {
		return pgtype.UUID{}, apierr.BadRequest("malformed product id")
	}
	return pgtype.UUID{Bytes: parsed.UUID(), Valid: true}, nil
}

func (h *Handlers) ListProducts(ctx context.Context, params catalog.ListProductsParams) (*catalog.ProductPage, error) {
	limit := params.Limit.Or(paging.DefaultLimit)
	after, err := paging.After("product", params.Cursor.Or(""))
	if err != nil {
		return nil, err
	}
	rows, err := h.q.ListProducts(ctx, store.ListProductsParams{After: after, PageSize: paging.Fetch(limit)})
	if err != nil {
		return nil, fmt.Errorf("list products: %w", err)
	}
	rows, more := paging.Rows(rows, limit)
	page := &catalog.ProductPage{Items: make([]catalog.Product, 0, len(rows))}
	for _, r := range rows {
		price, err := wirePrice(r.Price, r.Currency)
		if err != nil {
			return nil, err
		}
		page.Items = append(page.Items, catalog.Product{ID: productID(r.ID), Name: r.Name, Price: price})
	}
	if more {
		page.NextCursor = catalog.NewOptString(string(page.Items[len(page.Items)-1].ID))
	}
	return page, nil
}

func (h *Handlers) GetProduct(ctx context.Context, params catalog.GetProductParams) (*catalog.Product, error) {
	key, err := storedID(params.ID)
	if err != nil {
		return nil, err
	}
	row, err := h.q.GetProduct(ctx, key)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apierr.NotFound("product")
	}
	if err != nil {
		return nil, fmt.Errorf("get product: %w", err)
	}
	price, err := wirePrice(row.Price, row.Currency)
	if err != nil {
		return nil, err
	}
	return &catalog.Product{ID: productID(row.ID), Name: row.Name, Price: price}, nil
}

func (h *Handlers) CreateProduct(
	ctx context.Context, req *catalog.ProductInput, _ catalog.CreateProductParams,
) (*catalog.Product, error) {
	ctx, span := observability.StartSpan(ctx, "catalog.CreateProduct")
	defer span.End()

	err := h.requireOperator(ctx, "creating products")
	if err != nil {
		return nil, err
	}
	if req.Name == "" {
		return nil, apierr.BadRequest("name required")
	}
	price, currency, err := storedPrice(req.Price)
	if err != nil {
		return nil, err
	}
	key, err := mintID()
	if err != nil {
		return nil, err
	}
	row, err := h.q.CreateProduct(
		ctx,
		store.CreateProductParams{ID: key, Name: req.Name, Price: price, Currency: currency},
	)
	if err != nil {
		return nil, fmt.Errorf("create product: %w", err)
	}
	h.productsCreated.Add(ctx, 1)
	wire, err := wirePrice(row.Price, row.Currency)
	if err != nil {
		return nil, err
	}
	return &catalog.Product{ID: productID(row.ID), Name: row.Name, Price: wire}, nil
}

func (h *Handlers) UpdateProduct(
	ctx context.Context,
	req *catalog.ProductInput,
	params catalog.UpdateProductParams,
) (*catalog.Product, error) {
	ctx, span := observability.StartSpan(ctx, "catalog.UpdateProduct")
	defer span.End()

	err := h.requireOperator(ctx, "updating products")
	if err != nil {
		return nil, err
	}
	if req.Name == "" {
		return nil, apierr.BadRequest("name required")
	}
	price, currency, err := storedPrice(req.Price)
	if err != nil {
		return nil, err
	}
	key, err := storedID(params.ID)
	if err != nil {
		return nil, err
	}
	row, err := h.q.UpdateProduct(
		ctx,
		store.UpdateProductParams{
			ID:       key,
			Name:     req.Name,
			Price:    price,
			Currency: currency,
		},
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apierr.NotFound("product")
	}
	if err != nil {
		return nil, fmt.Errorf("update product: %w", err)
	}
	wire, err := wirePrice(row.Price, row.Currency)
	if err != nil {
		return nil, err
	}
	return &catalog.Product{ID: productID(row.ID), Name: row.Name, Price: wire}, nil
}

func (h *Handlers) DeleteProduct(ctx context.Context, params catalog.DeleteProductParams) error {
	ctx, span := observability.StartSpan(ctx, "catalog.DeleteProduct")
	defer span.End()

	err := h.requireOperator(ctx, "deleting products")
	if err != nil {
		return err
	}
	key, err := storedID(params.ID)
	if err != nil {
		return err
	}
	err = h.q.DeleteProduct(ctx, key)
	if err != nil {
		return fmt.Errorf("delete product: %w", err)
	}
	return nil
}

// NewError maps a handler error onto the generated RFC 9457 response, per ADR-0303.
func (h *Handlers) NewError(ctx context.Context, err error) *catalog.ErrorStatusCode {
	e := apierr.Resolved(ctx, err)

	problem := catalog.Problem{Type: e.Type, Title: e.Title, Status: e.Status}
	if e.Detail != "" {
		problem.Detail = catalog.NewOptString(e.Detail)
	}
	if e.TraceID != "" {
		problem.TraceID = catalog.NewOptString(e.TraceID)
	}
	for _, v := range e.Errors {
		problem.Errors = append(problem.Errors, catalog.ProblemErrorsItem{Pointer: v.Pointer, Message: v.Message})
	}
	return &catalog.ErrorStatusCode{StatusCode: e.Status, Response: problem}
}

// requireOperator gates a write on the shared OpenFGA Checker, per ADR-0304. The
// caller must be an authenticated operator. Reads with List and Get stay open. Only
// writes to the global catalog are gated, with `x-audience: internal`, per ADR-0303.
func (h *Handlers) requireOperator(ctx context.Context, action string) error {
	principal, _ := authmw.FromContext(ctx)
	if !principal.Authenticated() {
		return apierr.Unauthorized()
	}
	allowed, err := h.checker.Allowed(ctx, principal.Subject(), "member", "group:operator")
	if err != nil {
		return fmt.Errorf("require operator: %w", err)
	}
	if !allowed {
		return apierr.Forbidden(action + " requires operator")
	}
	return nil
}
