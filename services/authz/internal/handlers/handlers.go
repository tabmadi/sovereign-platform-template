// Package handlers implements the ogen-generated authz.Handler interface. It is spec-first like every HTTP service,
// but it owns no database, per ADR-0303 and ADR-0304.
package handlers

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"go.temporal.io/sdk/client"

	"github.com/tabmadi/sovereign-platform-template/libs/go/apierr"
	"github.com/tabmadi/sovereign-platform-template/libs/go/authz"
	"github.com/tabmadi/sovereign-platform-template/libs/go/paging"
	authzsdk "github.com/tabmadi/sovereign-platform-template/libs/go/sdks/authz"
	"github.com/tabmadi/sovereign-platform-template/services/authz/internal/hydra"
	"github.com/tabmadi/sovereign-platform-template/services/authz/internal/kratos"
	"github.com/tabmadi/sovereign-platform-template/services/authz/internal/workflows"
)

const (
	aalLevel2        = "aal2" // operator MFA assurance level, per ADR-0304
	operatorFlagTrue = "true" // metadata_public.operator, when set
	// The task queue that this service's worker serves. Its name is the service
	// name, like every other queue on the platform.
	taskQueue = "authz-queue"
	// Both legs are single calls. The limit covers their retries and does not hold a console request open for long.
	setOperatorTimeout = 30 * time.Second
)

type Handlers struct {
	checker     authz.Checker
	granter     authz.Granter
	fineGrained bool // when true, also require dashboard:<tool>#view in OpenFGA
	identities  *kratos.Admin
	clients     *hydra.Admin
	tc          client.Client
	log         *slog.Logger
}

func New(
	checker authz.Checker,
	granter authz.Granter,
	fineGrained bool,
	tc client.Client,
	log *slog.Logger,
) *Handlers {
	if log == nil {
		log = slog.Default()
	}
	return &Handlers{
		checker:     checker,
		granter:     granter,
		fineGrained: fineGrained,
		identities:  kratos.New(log),
		clients:     hydra.New(),
		tc:          tc,
		log:         log,
	}
}

var _ authzsdk.Handler = (*Handlers)(nil)

// Authorize answers in two layers, per ADR-0304. Coarse is a claim check on metadata_public.operator and AAL2. It
// makes no OpenFGA call, so a product-authz outage cannot lock operators out of the dashboards that diagnose it.
// Fine is `dashboard:<tool>#view`, enabled per project. A bare authenticated session never grants tool access.
func (h *Handlers) Authorize(ctx context.Context, req *authzsdk.AuthorizeRequest) (authzsdk.AuthorizeRes, error) {
	allowed, reason, err := h.decide(ctx, req)
	if err != nil {
		return nil, fmt.Errorf("authorize: %w", err)
	}
	// Auth audit event, per ADR-0304: who reached which tool, and the outcome.
	h.log.LogAttrs(
		ctx,
		slog.LevelInfo,
		"ops-authz decision",
		slog.String("subject", req.Subject),
		slog.String("tool", req.Tool),
		slog.Bool("allowed", allowed),
		slog.String("reason", reason),
	)
	if !allowed {
		// A deny is the expected answer here, not a failure: Oathkeeper reads the
		// body. It still has the platform error shape, per ADR-0303, so a client
		// parses one shape from every source.
		denied := apierr.Forbidden(reason).WithTrace(ctx)
		return &authzsdk.Problem{
			Type:   denied.Type,
			Title:  denied.Title,
			Status: denied.Status,
			Detail: authzsdk.NewOptString(denied.Detail),
		}, nil
	}
	return &authzsdk.AuthorizeOK{}, nil
}

// CheckRelation gives non-Go callers the same Checker that the services use, per ADR-0304 and ADR-0700.
// A deny is a 200 with `allowed: false`, not an error. An error would make a deny look the same as an
// authz outage.
func (h *Handlers) CheckRelation(
	ctx context.Context, req *authzsdk.RelationCheck,
) (*authzsdk.RelationDecision, error) {
	allowed, err := h.checker.Allowed(ctx, req.Subject, req.Relation, req.Object)
	if err != nil {
		return nil, fmt.Errorf("check relation, object %v: %w", req.Object, err)
	}
	h.log.LogAttrs(
		ctx,
		slog.LevelInfo,
		"relation decision",
		slog.String("subject", req.Subject),
		slog.String("relation", req.Relation),
		slog.String("object", req.Object),
		slog.Bool("allowed", allowed),
	)
	return &authzsdk.RelationDecision{Allowed: allowed}, nil
}

// ListIdentities exists because only authz may reach the Kratos admin API, per network-policies/30-ory.yaml. So the
// console fetches through here and does not call Kratos directly, per ADR-0401.
func (h *Handlers) ListIdentities(
	ctx context.Context, params authzsdk.ListIdentitiesParams,
) (*authzsdk.IdentityPage, error) {
	ids, next, err := h.identities.ListIdentities(ctx, params.Limit.Or(paging.DefaultLimit), params.Cursor.Or(""))
	if err != nil {
		return nil, fmt.Errorf("list identities: %w", err)
	}
	page := &authzsdk.IdentityPage{Items: ids}
	if next != "" {
		page.NextCursor = authzsdk.NewOptString(next)
	}
	return page, nil
}

// GetIdentity returns one identity by id. The console fills its edit form with it, per ADR-0401.
func (h *Handlers) GetIdentity(ctx context.Context, params authzsdk.GetIdentityParams) (*authzsdk.Identity, error) {
	full, err := h.identities.GetIdentity(ctx, params.ID)
	if err != nil {
		return nil, fmt.Errorf("get identity, id %v: %w", params.ID, err)
	}
	id := full.Flatten()
	return &id, nil
}

// UpdateIdentity writes a name as a PUT of the whole record. It writes operator with the SetOperator dual write, the
// one way to become an operator, per ADR-0304. That runs after the PUT, so the PUT cannot overwrite the flag.
func (h *Handlers) UpdateIdentity(
	ctx context.Context, req *authzsdk.IdentityUpdate, params authzsdk.UpdateIdentityParams,
) (*authzsdk.Identity, error) {
	full, err := h.identities.GetIdentity(ctx, params.ID)
	if err != nil {
		return nil, fmt.Errorf("load identity, id %v: %w", params.ID, err)
	}
	name, ok := req.Name.Get()
	if ok && name != full.Traits.Name {
		full.Traits.Name = name
		full, err = h.identities.PutIdentity(ctx, full)
		if err != nil {
			return nil, fmt.Errorf("update identity, id %v: %w", params.ID, err)
		}
	}
	operator, ok := req.Operator.Get()
	if ok && operator != full.Operator() {
		err = h.setOperator(ctx, params.ID, operator)
		if err != nil {
			return nil, err
		}
		full, err = h.identities.GetIdentity(ctx, params.ID)
		if err != nil {
			return nil, fmt.Errorf("load identity, id %v: %w", params.ID, err)
		}
	}
	id := full.Flatten()
	return &id, nil
}

// EndIdentitySessions ends every session of an identity, per ADR-0304. The admin console calls it, per ADR-0401.
func (h *Handlers) EndIdentitySessions(ctx context.Context, params authzsdk.EndIdentitySessionsParams) error {
	err := h.identities.DeleteSessions(ctx, params.ID)
	if err != nil {
		return fmt.Errorf("end sessions, id %v: %w", params.ID, err)
	}
	return nil
}

// NewError maps a handler error onto the generated RFC 9457 response, per ADR-0303.
func (h *Handlers) NewError(ctx context.Context, err error) *authzsdk.ErrorStatusCode {
	e := apierr.Resolved(ctx, err)

	problem := authzsdk.Problem{Type: e.Type, Title: e.Title, Status: e.Status}
	if e.Detail != "" {
		problem.Detail = authzsdk.NewOptString(e.Detail)
	}
	if e.TraceID != "" {
		problem.TraceID = authzsdk.NewOptString(e.TraceID)
	}
	for _, v := range e.Errors {
		problem.Errors = append(problem.Errors, authzsdk.ProblemErrorsItem{Pointer: v.Pointer, Message: v.Message})
	}
	return &authzsdk.ErrorStatusCode{StatusCode: e.Status, Response: problem}
}

// setOperator runs SetOperator to completion. The workflow id names the identity, so two concurrent edits of one
// identity share a run and do not race two dual writes.
func (h *Handlers) setOperator(ctx context.Context, identityID string, op bool) error {
	ctx, cancel := context.WithTimeout(ctx, setOperatorTimeout)
	defer cancel()
	run, err := h.tc.ExecuteWorkflow(
		ctx,
		client.StartWorkflowOptions{ID: "set-operator-" + identityID, TaskQueue: taskQueue},
		workflows.SetOperator,
		workflows.SetOperatorInput{IdentityID: identityID, Operator: op},
	)
	if err == nil {
		err = run.Get(ctx, nil)
	}
	if err != nil {
		return fmt.Errorf("change the operator role, id %v, operator %v: %w", identityID, op, err)
	}
	return nil
}

// decide returns the allow or deny decision and its reason. The error is non-nil
// only on an infrastructure failure, such as an OpenFGA call error, never on a deny.
func (h *Handlers) decide(ctx context.Context, req *authzsdk.AuthorizeRequest) (bool, string, error) {
	if req.Subject == "" {
		return false, "no session", nil
	}
	// Coarse gate: a CLAIM, not a Checker call. It needs an AAL2 session and the operator flag in metadata_public, which
	// only the admin API writes. It makes no OpenFGA call, so a product-authz outage never locks operators out.
	if req.Aal != aalLevel2 {
		return false, "aal2 required", nil
	}
	if req.Operator != operatorFlagTrue {
		return false, "not an operator", nil
	}
	// Optional fine gate: a per-tool grant in OpenFGA. It runs only when enabled.
	if h.fineGrained {
		ok, err := h.checker.Allowed(ctx, "user:"+req.Subject, "view", "dashboard:"+req.Tool)
		if err != nil {
			return false, "", fmt.Errorf("checker: %w", err)
		}
		if !ok {
			return false, "no grant for " + req.Tool, nil
		}
	}
	return true, "ok", nil
}
