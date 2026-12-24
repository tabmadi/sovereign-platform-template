package handlers

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/tabmadi/sovereign-platform-template/libs/go/apierr"
	authzsdk "github.com/tabmadi/sovereign-platform-template/libs/go/sdks/authz"
	"github.com/tabmadi/sovereign-platform-template/services/authz/internal/hydra"
)

// hydraWith answers GET /admin/clients/<id> with the given body, like the admin API of Hydra.
func hydraWith(t *testing.T, body string) *hydra.Admin {
	t.Helper()
	answer := func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/admin/clients/client-1" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(body))
	}
	srv := httptest.NewServer(http.HandlerFunc(answer))
	t.Cleanup(srv.Close)
	return hydra.NewAt(srv.URL)
}

func hook(t *testing.T, admin *hydra.Admin) (*authzsdk.TokenHookResponse, error) {
	t.Helper()
	h := New(nil, nil, false, nil, nil)
	h.clients = admin
	req := &authzsdk.TokenHookRequest{Request: authzsdk.TokenHookRequestRequest{ClientID: "client-1"}}
	return h.TokenHook(t.Context(), req)
}

func TestTokenHook(t *testing.T) {
	t.Parallel()
	t.Run("AUZ-012 the token carries the org of the client", testOrgInToken)
	t.Run("AUZ-013 a client with no org gets no token", testNoOrgNoToken)
}

func testOrgInToken(t *testing.T) {
	t.Parallel()
	const org = "org_01kztmx9e0fq1r13w5d1aerqw6"
	res, err := hook(t, hydraWith(t, `{"client_id":"client-1","metadata":{"org_id":"`+org+`"}}`))
	if err != nil {
		t.Fatal(err)
	}
	if got := res.Session.AccessToken.OrgID; got != org {
		t.Fatalf("org_id = %q", got)
	}
}

func testNoOrgNoToken(t *testing.T) {
	t.Parallel()
	_, err := hook(t, hydraWith(t, `{"client_id":"client-1","metadata":{}}`))
	e, ok := apierr.As(err)
	if !ok || e.Status != http.StatusForbidden {
		t.Fatalf("got %v", err)
	}
}
