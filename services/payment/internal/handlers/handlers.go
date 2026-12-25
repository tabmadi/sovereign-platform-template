// Package handlers implement the ogen-generated payment.Handler interface, per ADR-0303.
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
	"go.temporal.io/sdk/client"

	"github.com/tabmadi/sovereign-platform-template/libs/go/apierr"
	"github.com/tabmadi/sovereign-platform-template/libs/go/authmw"
	"github.com/tabmadi/sovereign-platform-template/libs/go/authz"
	"github.com/tabmadi/sovereign-platform-template/libs/go/id"
	"github.com/tabmadi/sovereign-platform-template/libs/go/money"
	"github.com/tabmadi/sovereign-platform-template/libs/go/observability"
	"github.com/tabmadi/sovereign-platform-template/libs/go/paging"
	"github.com/tabmadi/sovereign-platform-template/libs/go/sdks/payment"
	"github.com/tabmadi/sovereign-platform-template/services/payment/internal/store"
	"github.com/tabmadi/sovereign-platform-template/services/payment/internal/workflows"
)

const serviceName = "payment"

type Handlers struct {
	q              store.Querier
	tc             client.Client
	checker        authz.Checker
	chargesCreated metric.Int64Counter
}

func New(db *pgxpool.Pool, tc client.Client, checker authz.Checker) *Handlers {
	return &Handlers{
		q:              store.New(db),
		tc:             tc,
		checker:        checker,
		chargesCreated: observability.Counter("payment.charges_created"),
	}
}

var _ payment.Handler = (*Handlers)(nil)

// These four are the transport boundary, per ADR-0003. orders mints an order id, and this service only carries it,
// so it is encoded under the orders prefix. They return an error and do not panic, because one spec edit can make
// the generated validator and these calls disagree.
func chargeID(u pgtype.UUID) payment.ChargeId {
	return payment.ChargeId(id.MustFrom("charge", uuid.UUID(u.Bytes)).String())
}

func orderID(u pgtype.UUID) payment.OrderId {
	return payment.OrderId(id.MustFrom("order", uuid.UUID(u.Bytes)).String())
}

// mintChargeID is where an identifier enters the system, per ADR-0003. The service holds it before the insert, so a
// failed write still has an identifier to name in the failure.
func mintChargeID() (pgtype.UUID, error) {
	v, err := id.New("charge")
	if err != nil {
		return pgtype.UUID{}, fmt.Errorf("mint charge id: %w", err)
	}
	return pgtype.UUID{Bytes: v.UUID(), Valid: true}, nil
}

func storedChargeID(v payment.ChargeId) (pgtype.UUID, error) {
	parsed, err := id.Parse("charge", string(v))
	if err != nil {
		return pgtype.UUID{}, apierr.BadRequest("malformed charge id")
	}
	return pgtype.UUID{Bytes: parsed.UUID(), Valid: true}, nil
}

func storedOrderID(v payment.OrderId) (pgtype.UUID, error) {
	parsed, err := id.Parse("order", string(v))
	if err != nil {
		return pgtype.UUID{}, apierr.BadRequest("malformed order id")
	}
	return pgtype.UUID{Bytes: parsed.UUID(), Valid: true}, nil
}

func (h *Handlers) CreateCharge(
	ctx context.Context,
	req *payment.ChargeInput,
	params payment.CreateChargeParams,
) (*payment.WorkflowHandle, error) {
	ctx, span := observability.StartSpan(ctx, "payment.CreateCharge")
	defer span.End()

	if params.IdempotencyKey == "" {
		return nil, apierr.BadRequest("Idempotency-Key required")
	}
	// The shared money type validates the amount, not a range check. A `numeric(19,4)`
	// column has no int32 limit to guard. Only the decimal form or the currency can
	// arrive wrong.
	amount, err := money.Parse(req.Amount.Amount, req.Amount.Currency)
	if err != nil {
		return nil, apierr.BadRequest(err.Error())
	}
	if amount.Sign() <= 0 {
		return nil, apierr.BadRequest("amount must be positive")
	}

	// The idempotency lookup runs before anything else, per ADR-0302.
	existing, err := h.q.GetByIdempotencyKey(ctx, params.IdempotencyKey)
	if err == nil {
		cid := string(chargeID(existing.ID))
		return handle("charge-"+cid, cid), nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, fmt.Errorf("create charge: %w", err)
	}

	created, err := h.insertCharge(ctx, req.OrderID, amount, params.IdempotencyKey)
	if err != nil {
		return nil, err
	}
	cid := string(chargeID(created.ID))

	_, err = h.tc.ExecuteWorkflow(
		ctx,
		client.StartWorkflowOptions{
			ID:        "charge-" + cid,
			TaskQueue: serviceName + "-queue",
		},
		workflows.Charge,
		workflows.ChargeInput{
			ChargeID: cid,
			OrderID:  string(orderID(created.OrderID)),
			Amount:   amount,
		},
	)
	if err != nil {
		return nil, fmt.Errorf("create charge: %w", err)
	}
	h.chargesCreated.Add(ctx, 1)
	return handle("charge-"+cid, cid), nil
}

func (h *Handlers) RefundCharge(
	ctx context.Context,
	req *payment.RefundInput,
	params payment.RefundChargeParams,
) (*payment.WorkflowHandle, error) {
	ctx, span := observability.StartSpan(ctx, "payment.RefundCharge")
	defer span.End()

	err := h.requireOperator(ctx, "refunding charges")
	if err != nil {
		return nil, err
	}
	key, err := storedChargeID(params.ID)
	if err != nil {
		return nil, err
	}
	row, err := h.q.GetCharge(ctx, key)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apierr.NotFound("charge")
	}
	if err != nil {
		return nil, fmt.Errorf("refund charge: %w", err)
	}
	if row.Status != "settled" {
		return nil, apierr.Conflict("only settled charges can be refunded")
	}

	cid := string(params.ID)
	_, err = h.tc.ExecuteWorkflow(
		ctx,
		client.StartWorkflowOptions{
			ID:        "refund-" + cid,
			TaskQueue: serviceName + "-queue",
		},
		workflows.Refund,
		workflows.RefundInput{ChargeID: cid, Reason: req.Reason},
	)
	if err != nil {
		return nil, fmt.Errorf("refund charge: %w", err)
	}
	return handle("refund-"+cid, cid), nil
}

// ListCharges lists every charge, not only the caller's. It is a back-office view with `x-audience: internal`, so it
// is operator-gated and not scoped.
func (h *Handlers) ListCharges(ctx context.Context, params payment.ListChargesParams) (*payment.ChargePage, error) {
	err := h.requireOperator(ctx, "listing every charge")
	if err != nil {
		return nil, err
	}
	limit := params.Limit.Or(paging.DefaultLimit)
	after, err := paging.After("charge", params.Cursor.Or(""))
	if err != nil {
		return nil, err
	}
	rows, err := h.q.ListCharges(ctx, store.ListChargesParams{After: after, PageSize: paging.Fetch(limit)})
	if err != nil {
		return nil, fmt.Errorf("list charges: %w", err)
	}
	rows, more := paging.Rows(rows, limit)
	page := &payment.ChargePage{Items: make([]payment.Charge, 0, len(rows))}
	for _, r := range rows {
		wire, err := wireAmount(r.Amount, r.Currency)
		if err != nil {
			return nil, err
		}
		page.Items = append(
			page.Items,
			payment.Charge{
				ID:      chargeID(r.ID),
				OrderID: orderID(r.OrderID),
				Amount:  wire,
				Status:  payment.ChargeStatus(r.Status),
			},
		)
	}
	if more {
		page.NextCursor = payment.NewOptString(string(page.Items[len(page.Items)-1].ID))
	}
	return page, nil
}

func (h *Handlers) GetCharge(ctx context.Context, params payment.GetChargeParams) (*payment.Charge, error) {
	key, err := storedChargeID(params.ID)
	if err != nil {
		return nil, err
	}
	err = h.requireReader(ctx, "charge:"+string(params.ID))
	if err != nil {
		return nil, err
	}
	row, err := h.q.GetCharge(ctx, key)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apierr.NotFound("charge")
	}
	if err != nil {
		return nil, fmt.Errorf("get charge: %w", err)
	}
	wire, err := wireAmount(row.Amount, row.Currency)
	if err != nil {
		return nil, err
	}
	return &payment.Charge{
		ID:      chargeID(row.ID),
		OrderID: orderID(row.OrderID),
		Amount:  wire,
		Status:  payment.ChargeStatus(row.Status),
	}, nil
}

func handle(workflowID, chargeID string) *payment.WorkflowHandle {
	return &payment.WorkflowHandle{
		ID:        workflowID,
		RunID:     chargeID,
		Status:    payment.WorkflowHandleStatusRunning,
		ResultURL: payment.NewOptString("/api/charges/" + chargeID),
	}
}

// NewError maps a handler error onto the generated RFC 9457 response, per ADR-0303.
func (h *Handlers) NewError(ctx context.Context, err error) *payment.ErrorStatusCode {
	e := apierr.Resolved(ctx, err)

	problem := payment.Problem{Type: e.Type, Title: e.Title, Status: e.Status}
	if e.Detail != "" {
		problem.Detail = payment.NewOptString(e.Detail)
	}
	if e.TraceID != "" {
		problem.TraceID = payment.NewOptString(e.TraceID)
	}
	for _, v := range e.Errors {
		problem.Errors = append(problem.Errors, payment.ProblemErrorsItem{Pointer: v.Pointer, Message: v.Message})
	}
	return &payment.ErrorStatusCode{StatusCode: e.Status, Response: problem}
}

// wireAmount goes through money.Amount, so the value matches what the shared type produces everywhere else. It does
// not use the driver's format for a numeric, per ADR-0300.
func wireAmount(amount pgtype.Numeric, currency string) (payment.Money, error) {
	raw, err := amount.Value()
	if err != nil {
		return payment.Money{}, fmt.Errorf("wire amount: %w", err)
	}
	text, ok := raw.(string)
	if !ok {
		return payment.Money{}, errors.New("amount is not a numeric")
	}
	parsed, err := money.Parse(text, currency)
	if err != nil {
		return payment.Money{}, fmt.Errorf("wire amount: %w", err)
	}
	return payment.Money{Amount: parsed.String(), Currency: parsed.Currency()}, nil
}

// insertCharge writes the row with the two identifiers it needs: the order's, decoded
// from the wire, and its own, minted here, per ADR-0003. The amount arrives already
// parsed, so the validation stays with its request.
func (h *Handlers) insertCharge(
	ctx context.Context,
	order payment.OrderId,
	amount money.Amount,
	idempotencyKey string,
) (store.CreateChargeRow, error) {
	orderKey, err := storedOrderID(order)
	if err != nil {
		return store.CreateChargeRow{}, err
	}
	key, err := mintChargeID()
	if err != nil {
		return store.CreateChargeRow{}, err
	}
	var stored pgtype.Numeric
	err = stored.Scan(amount.String())
	if err != nil {
		return store.CreateChargeRow{}, fmt.Errorf("insert charge: %w", err)
	}
	created, err := h.q.CreateCharge(
		ctx,
		store.CreateChargeParams{
			ID:             key,
			OrderID:        orderKey,
			Amount:         stored,
			Currency:       amount.Currency(),
			IdempotencyKey: idempotencyKey,
		},
	)
	if err != nil {
		return store.CreateChargeRow{}, fmt.Errorf("insert charge: %w", err)
	}
	return created, nil
}

// An unguessable identifier is not an access control, per ADR-0003. `charge#read` resolves through the charge's order,
// so the buyer and the owning org's admins reach it.
func (h *Handlers) requireReader(ctx context.Context, object string) error {
	principal, _ := authmw.FromContext(ctx)
	if !principal.Authenticated() {
		return apierr.Unauthorized()
	}
	allowed, err := h.checker.Allowed(ctx, principal.Subject(), "read", object)
	if err != nil {
		return fmt.Errorf("require reader: %w", err)
	}
	if allowed {
		return nil
	}
	return h.requireOperator(ctx, "reading a charge against someone else's order")
}

// requireOperator gates a write on the shared Checker, per ADR-0304. Reads and creating a charge stay open. Only the
// destructive refund is gated.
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
