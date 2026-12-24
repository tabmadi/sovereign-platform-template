package handlers

import (
	"context"
	"errors"
	"fmt"

	"github.com/tabmadi/sovereign-platform-template/libs/go/apierr"
	authzsdk "github.com/tabmadi/sovereign-platform-template/libs/go/sdks/authz"
	"github.com/tabmadi/sovereign-platform-template/services/authz/internal/hydra"
)

// TokenHook puts the org of a machine client into its access token, per ADR-0304. Hydra calls it before it issues
// the token, and a refusal here means that Hydra issues none. So a client with no org cannot call the API at all.
func (h *Handlers) TokenHook(
	ctx context.Context, req *authzsdk.TokenHookRequest,
) (*authzsdk.TokenHookResponse, error) {
	org, err := h.clients.OrgOf(ctx, req.Request.ClientID)
	if errors.Is(err, hydra.ErrNoOrg) {
		return nil, apierr.Forbidden("this client names no org, so it acts for nobody")
	}
	if err != nil {
		return nil, fmt.Errorf("token hook: %w", err)
	}
	return &authzsdk.TokenHookResponse{
		Session: authzsdk.TokenHookResponseSession{
			AccessToken: authzsdk.TokenHookResponseSessionAccessToken{OrgID: org},
		},
	}, nil
}
