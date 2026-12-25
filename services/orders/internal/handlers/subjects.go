package handlers

import (
	"context"
	"fmt"

	"github.com/tabmadi/sovereign-platform-template/libs/go/paging"
	orders "github.com/tabmadi/sovereign-platform-template/libs/go/sdks/orders"
	"github.com/tabmadi/sovereign-platform-template/services/orders/internal/store"
)

// The three handlers below answer the platform worker, east-west, per ADR-0300. They have no edge route, and a
// NetworkPolicy admits only the worker. So they carry no Checker call, like the Kratos webhook of orgs.

// ListOrderSubjects returns at most `limit` owners after `cursor`, in order. A page with more after it sets
// `next_cursor`.
func (h *Handlers) ListOrderSubjects(
	ctx context.Context, params orders.ListOrderSubjectsParams,
) (*orders.SubjectPage, error) {
	limit := params.Limit.Or(paging.DefaultLimit)
	ids, err := h.q.ListOrderSubjects(
		ctx,
		store.ListOrderSubjectsParams{
			After:    params.Cursor.Or(""),
			PageSize: paging.Fetch(limit),
		},
	)
	if err != nil {
		return nil, fmt.Errorf("list order subjects: %w", err)
	}
	ids, more := paging.Rows(ids, limit)
	page := &orders.SubjectPage{Items: ids}
	if page.Items == nil {
		page.Items = []string{}
	}
	if more {
		page.NextCursor = orders.NewOptString(ids[len(ids)-1])
	}
	return page, nil
}

// ExportOrdersSubject reads every order that the subject placed, per ADR-0300.
func (h *Handlers) ExportOrdersSubject(
	ctx context.Context, params orders.ExportOrdersSubjectParams,
) (*orders.SubjectOrders, error) {
	rows, err := h.q.ExportSubjectOrders(ctx, params.IdentityID)
	if err != nil {
		return nil, fmt.Errorf("export orders subject: %w", err)
	}
	out := &orders.SubjectOrders{Orders: make([]orders.Order, 0, len(rows))}
	for _, r := range rows {
		total, err := wireTotal(r.Total, r.Currency)
		if err != nil {
			return nil, err
		}
		out.Orders = append(
			out.Orders,
			orders.Order{
				ID:        orderID(r.ID),
				ProductID: productID(r.ProductID),
				Quantity:  int(r.Quantity),
				Total:     total,
				Status:    orders.OrderStatus(r.Status),
			},
		)
	}
	return out, nil
}

// EraseOrdersSubject anonymises the owner of the subject's orders, per ADR-0300. A second call changes no row.
func (h *Handlers) EraseOrdersSubject(
	ctx context.Context, req *orders.ErasureRequest, params orders.EraseOrdersSubjectParams,
) (*orders.ErasureResult, error) {
	n, err := h.q.EraseSubjectOrders(
		ctx,
		store.EraseSubjectOrdersParams{
			IdentityID: params.IdentityID,
			Pseudonym:  req.Pseudonym,
		},
	)
	if err != nil {
		return nil, fmt.Errorf("erase orders subject: %w", err)
	}
	return &orders.ErasureResult{Rows: int(n)}, nil
}
