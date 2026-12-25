// Package handlers implement the ogen-generated orgs.Handler interface, per ADR-0303.
package handlers

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.temporal.io/sdk/client"

	"github.com/tabmadi/sovereign-platform-template/libs/go/apierr"
	"github.com/tabmadi/sovereign-platform-template/libs/go/authmw"
	"github.com/tabmadi/sovereign-platform-template/libs/go/authz"
	"github.com/tabmadi/sovereign-platform-template/libs/go/id"
	"github.com/tabmadi/sovereign-platform-template/libs/go/paging"
	orgs "github.com/tabmadi/sovereign-platform-template/libs/go/sdks/orgs"
	"github.com/tabmadi/sovereign-platform-template/services/orgs/internal/store"
	"github.com/tabmadi/sovereign-platform-template/services/orgs/internal/workflows"
)

const serviceName = "orgs"

type Handlers struct {
	q       store.Querier
	tc      client.Client
	checker authz.Checker
}

func New(db *pgxpool.Pool, tc client.Client, checker authz.Checker) *Handlers {
	return &Handlers{q: store.New(db), tc: tc, checker: checker}
}

var _ orgs.Handler = (*Handlers)(nil)

// orgID and storedID are the transport boundary, per ADR-0003. The column holds a bare uuid, and the wire carries
// `org_` and the base32 form. They return an error and do not panic, because one spec edit can make the generated
// validator and this call disagree.
func orgID(u pgtype.UUID) orgs.OrgId {
	return orgs.OrgId(id.MustFrom("org", uuid.UUID(u.Bytes)).String())
}

func storedID(v orgs.OrgId) (pgtype.UUID, error) {
	parsed, err := id.Parse("org", string(v))
	if err != nil {
		return pgtype.UUID{}, apierr.BadRequest("malformed org id")
	}
	return pgtype.UUID{Bytes: parsed.UUID(), Valid: true}, nil
}

func (h *Handlers) GetOrg(ctx context.Context, params orgs.GetOrgParams) (*orgs.Org, error) {
	key, err := storedID(params.ID)
	if err != nil {
		return nil, err
	}
	err = h.requireReader(ctx, "org:"+string(params.ID))
	if err != nil {
		return nil, err
	}
	row, err := h.q.GetOrg(ctx, key)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apierr.NotFound("org")
	}
	if err != nil {
		return nil, fmt.Errorf("get org: %w", err)
	}
	return &orgs.Org{ID: orgID(row.ID), Name: row.Name}, nil
}

// OnIdentityCreated is the Kratos post-registration webhook, per ADR-0304. It starts RegisterUser and does not write
// directly, because the personal org spans the orgs database and the OpenFGA owner tuple. The workflow id comes from
// the identity, so a duplicate delivery is a no-op.
func (h *Handlers) OnIdentityCreated(ctx context.Context, req *orgs.OnIdentityCreatedReq) error {
	identityID, ok := req.IdentityID.Get()
	if !ok || identityID == "" {
		return apierr.BadRequest("identity_id required")
	}

	_, err := h.tc.ExecuteWorkflow(
		ctx,
		client.StartWorkflowOptions{
			ID:        "register-user-" + identityID,
			TaskQueue: serviceName + "-queue",
		},
		workflows.RegisterUser,
		workflows.RegisterInput{IdentityID: identityID},
	)
	if err != nil {
		return fmt.Errorf("on identity created: %w", err)
	}
	return nil
}

// ListOrgs lists every org, not only the caller's. It is a back-office view with `x-audience: internal`, so it is
// operator-gated and not scoped.
func (h *Handlers) ListOrgs(ctx context.Context, params orgs.ListOrgsParams) (*orgs.OrgPage, error) {
	err := h.requireOperator(ctx, "listing every org")
	if err != nil {
		return nil, err
	}
	limit := params.Limit.Or(paging.DefaultLimit)
	after, err := paging.After("org", params.Cursor.Or(""))
	if err != nil {
		return nil, err
	}
	rows, err := h.q.ListOrgs(ctx, store.ListOrgsParams{After: after, PageSize: paging.Fetch(limit)})
	if err != nil {
		return nil, fmt.Errorf("list orgs: %w", err)
	}
	rows, more := paging.Rows(rows, limit)
	page := &orgs.OrgPage{Items: make([]orgs.Org, 0, len(rows))}
	for _, r := range rows {
		page.Items = append(page.Items, orgs.Org{ID: orgID(r.ID), Name: r.Name})
	}
	if more {
		page.NextCursor = orgs.NewOptString(string(page.Items[len(page.Items)-1].ID))
	}
	return page, nil
}

func (h *Handlers) UpdateOrg(ctx context.Context, req *orgs.OrgInput, params orgs.UpdateOrgParams) (*orgs.Org, error) {
	err := h.requireOperator(ctx, "updating orgs")
	if err != nil {
		return nil, err
	}
	if req.Name == "" {
		return nil, apierr.BadRequest("name required")
	}
	key, err := storedID(params.ID)
	if err != nil {
		return nil, err
	}
	row, err := h.q.UpdateOrg(
		ctx,
		store.UpdateOrgParams{
			ID:   key,
			Name: req.Name,
		},
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apierr.NotFound("org")
	}
	if err != nil {
		return nil, fmt.Errorf("update org: %w", err)
	}
	return &orgs.Org{ID: orgID(row.ID), Name: row.Name}, nil
}

func (h *Handlers) DeleteOrg(ctx context.Context, params orgs.DeleteOrgParams) error {
	err := h.requireOperator(ctx, "deleting orgs")
	if err != nil {
		return err
	}
	key, err := storedID(params.ID)
	if err != nil {
		return err
	}
	err = h.q.DeleteOrg(ctx, key)
	if err != nil {
		return fmt.Errorf("delete org: %w", err)
	}
	return nil
}

// NewError maps a handler error onto the generated RFC 9457 response, per ADR-0303.
func (h *Handlers) NewError(ctx context.Context, err error) *orgs.ErrorStatusCode {
	e := apierr.Resolved(ctx, err)

	problem := orgs.Problem{Type: e.Type, Title: e.Title, Status: e.Status}
	if e.Detail != "" {
		problem.Detail = orgs.NewOptString(e.Detail)
	}
	if e.TraceID != "" {
		problem.TraceID = orgs.NewOptString(e.TraceID)
	}
	for _, v := range e.Errors {
		problem.Errors = append(problem.Errors, orgs.ProblemErrorsItem{Pointer: v.Pointer, Message: v.Message})
	}
	return &orgs.ErrorStatusCode{StatusCode: e.Status, Response: problem}
}

// An unguessable identifier is not an access control, per ADR-0003. `org#read` resolves the org's members and admins.
// An operator reaches every org through the back-office grant.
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
	return h.requireOperator(ctx, "reading an org they are not a member of")
}

// requireOperator gates a write on the shared Checker, per ADR-0304. Reads and the registration webhook stay open.
// Only the operator-facing mutations are gated.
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
