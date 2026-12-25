package handlers

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	authzsdk "github.com/tabmadi/sovereign-platform-template/libs/go/sdks/authz"
	"github.com/tabmadi/sovereign-platform-template/services/authz/internal/kratos"
)

const (
	subjectAlice = "alice"
	subjectBob   = "bob"
	toolGrafana  = "grafana"
	toolHubble   = "hubble"

	traitEmail   = "email"
	traitName    = "name"
	metaOperator = "operator"

	opEmail    = "op@example.com"
	stateValue = "active"
)

// fakeChecker returns fixed answers keyed by `permission resource`. It also
// records if it was called, so tests can assert that the coarse gate never
// calls OpenFGA.
type fakeChecker struct {
	answers map[string]bool
	called  bool
}

func (f *fakeChecker) Allowed(_ context.Context, _, permission, resource string) (bool, error) {
	f.called = true
	return f.answers[permission+" "+resource], nil
}

func req(subject, tool, aal, operator string) *authzsdk.AuthorizeRequest {
	return &authzsdk.AuthorizeRequest{Subject: subject, Tool: tool, Aal: aal, Operator: operator}
}

// decideStatus runs Authorize and reduces the response variant to its HTTP status:
// 200 for allow with AuthorizeOK, 403 for deny with Problem.
func decideStatus(t *testing.T, h *Handlers, r *authzsdk.AuthorizeRequest) int {
	t.Helper()
	res, err := h.Authorize(context.Background(), r)
	if err != nil {
		t.Fatalf("Authorize returned error: %v", err)
	}
	switch res.(type) {
	case *authzsdk.AuthorizeOK:
		return 200
	case *authzsdk.Problem:
		return 403
	default:
		t.Fatalf("unexpected response type %T", res)
		return 0
	}
}

// AUZ-005. The coarse gate is a claim check on the operator flag and AAL2. It makes no
// OpenFGA call, so a product-authz outage cannot lock operators out, per ADR-0304.
func TestCoarseClaimGate(t *testing.T) {
	t.Parallel()
	checker := &fakeChecker{}
	h := New(checker, nil, false, nil, nil) // coarse gate only, with the fine layer off

	cases := []struct {
		name string
		req  *authzsdk.AuthorizeRequest
		want int
	}{
		{"AUZ-001 operator + aal2", req(subjectAlice, toolGrafana, aalLevel2, operatorFlagTrue), 200},
		{"AUZ-001 operator + aal2, any tool", req(subjectAlice, toolHubble, aalLevel2, operatorFlagTrue), 200},
		{"AUZ-002 operator but aal1", req(subjectAlice, toolGrafana, "aal1", operatorFlagTrue), 403},
		{"AUZ-003 aal2 but not operator", req(subjectBob, toolGrafana, aalLevel2, "false"), 403},
		{"AUZ-003 operator flag empty", req(subjectBob, toolGrafana, aalLevel2, ""), 403},
		{"AUZ-004 anonymous", req("", toolGrafana, aalLevel2, operatorFlagTrue), 403},
	}
	for _, tc := range cases {
		t.Run(
			tc.name,
			func(t *testing.T) {
				t.Parallel()
				got := decideStatus(t, h, tc.req)
				if got != tc.want {
					t.Fatalf("status = %d, want %d", got, tc.want)
				}
			},
		)
	}

	if checker.called {
		t.Fatal("coarse gate called OpenFGA, and it must not: break-glass independence, per ADR-0304")
	}
}

// AUZ-006. The fine layer admits an operator only to a tool that the operator holds a view grant on.
func TestFineGrainedGate(t *testing.T) {
	t.Parallel()
	// alice holds o11y but not map.
	h := New(&fakeChecker{answers: map[string]bool{"view dashboard:grafana": true}}, nil, true, nil, nil)

	granted := decideStatus(t, h, req(subjectAlice, toolGrafana, aalLevel2, operatorFlagTrue))
	if granted != 200 {
		t.Fatalf("granted tool status = %d, want 200", granted)
	}
	ungranted := decideStatus(t, h, req(subjectAlice, toolHubble, aalLevel2, operatorFlagTrue))
	if ungranted != 403 {
		t.Fatalf("ungranted tool status = %d, want 403", ungranted)
	}
	// The coarse gate still runs first: a non-operator is denied before the fine check.
	nonOperator := decideStatus(t, h, req(subjectBob, toolGrafana, aalLevel2, "false"))
	if nonOperator != 403 {
		t.Fatalf("non-operator status = %d, want 403", nonOperator)
	}
}

// fakeIdentity is the one identity that fakeKratos knows.
const fakeIdentity = "id-1"

// fakeKratos stands in for the Kratos admin identity API. list returns a fixed page, get returns one full identity,
// and put returns the body it received.
func fakeKratos(t *testing.T, gotPut *map[string]any) *httptest.Server {
	t.Helper()
	full := map[string]any{
		"id": fakeIdentity, "schema_id": kratos.SchemaUserV1, "state": stateValue,
		"traits":          map[string]any{traitEmail: opEmail, traitName: "Op One"},
		"metadata_public": map[string]any{metaOperator: true, "org_id": "org-1"},
	}
	writeJSON := func(w http.ResponseWriter, v any) {
		err := json.NewEncoder(w).Encode(v)
		if err != nil {
			t.Errorf("encode response: %v", err)
		}
	}
	handler := func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/admin/identities":
			user := map[string]any{
				"id": "id-2", "schema_id": kratos.SchemaUserV1, "state": stateValue,
				"traits": map[string]any{traitEmail: "user@example.com", traitName: "User Two"},
			}
			if r.URL.Query().Get("page_token") == "" {
				w.Header().Set("Link", `</admin/identities?page_size=2&page_token=t2>; rel="next"`)
			}
			writeJSON(w, []any{full, user})
		case r.Method == http.MethodDelete && r.URL.Path == "/admin/identities/"+fakeIdentity+"/sessions":
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodDelete && r.URL.Path == "/admin/identities/id-9/sessions":
			w.WriteHeader(http.StatusNotFound)
		case r.Method == http.MethodGet && r.URL.Path == "/admin/identities/id-1":
			writeJSON(w, full)
		case r.Method == http.MethodPut && r.URL.Path == "/admin/identities/id-1":
			body, _ := io.ReadAll(r.Body)
			_ = json.Unmarshal(body, gotPut)
			_, _ = w.Write(body) // return the updated identity
		default:
			t.Errorf("unexpected kratos call %s %s", r.Method, r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}
	return httptest.NewServer(http.HandlerFunc(handler))
}

func newKratosHandlers(url string) *Handlers {
	h := New(nil, nil, false, nil, nil)
	h.identities = kratos.NewAt(url, nil)
	return h
}

// AUZ-007.
// ListIdentities flattens each Kratos identity. It reads the operator flag from metadata_public, and a missing flag
// is false.
func TestListIdentities(t *testing.T) {
	t.Parallel()
	srv := fakeKratos(t, &map[string]any{})
	defer srv.Close()
	h := newKratosHandlers(srv.URL)

	page, err := h.ListIdentities(context.Background(), authzsdk.ListIdentitiesParams{})
	if err != nil {
		t.Fatalf("ListIdentities: %v", err)
	}
	if page.NextCursor.Value != "t2" {
		t.Errorf("next_cursor = %q, want the page token of the next link", page.NextCursor.Value)
	}
	last, err := h.ListIdentities(
		context.Background(),
		authzsdk.ListIdentitiesParams{Cursor: authzsdk.NewOptString("t2")},
	)
	if err != nil {
		t.Fatalf("ListIdentities, second page: %v", err)
	}
	if last.NextCursor.Set {
		t.Errorf("the last page has a next_cursor %q", last.NextCursor.Value)
	}
	ids := page.Items
	if len(ids) != 2 {
		t.Fatalf("len = %d, want 2", len(ids))
	}
	if ids[0].Email != opEmail || !ids[0].Operator.Value {
		t.Errorf("identity[0] = %+v, want operator op@example.com", ids[0])
	}
	if ids[1].Operator.Value {
		t.Errorf("identity[1] operator = true, want false because the flag is absent")
	}
}

// AUZ-014.
// EndIdentitySessions asks Kratos to end every session of the identity, and Kratos answers 204.
func TestEndIdentitySessions(t *testing.T) {
	t.Parallel()
	srv := fakeKratos(t, &map[string]any{})
	defer srv.Close()
	h := newKratosHandlers(srv.URL)

	err := h.EndIdentitySessions(context.Background(), authzsdk.EndIdentitySessionsParams{ID: fakeIdentity})
	if err != nil {
		t.Fatalf("EndIdentitySessions: %v", err)
	}
	err = h.EndIdentitySessions(context.Background(), authzsdk.EndIdentitySessionsParams{ID: "id-9"})
	if err == nil {
		t.Fatal("an unknown identity must fail")
	}
}

// AUZ-008.
// UpdateIdentity puts only the changed fields onto the current identity. A Kratos PUT replaces the whole record, so
// this keeps schema_id, state, email, and the metadata_public keys that the edge reads.
func TestUpdateIdentityPreservesRecord(t *testing.T) {
	t.Parallel()
	got := map[string]any{}
	srv := fakeKratos(t, &got)
	defer srv.Close()
	h := newKratosHandlers(srv.URL)

	// The operator value does not change, so no workflow starts. This handler has no Temporal client to start one.
	body := &authzsdk.IdentityUpdate{Name: authzsdk.NewOptString("Renamed"), Operator: authzsdk.NewOptBool(true)}
	updated, err := h.UpdateIdentity(context.Background(), body, authzsdk.UpdateIdentityParams{ID: fakeIdentity})
	if err != nil {
		t.Fatalf("UpdateIdentity: %v", err)
	}
	if got["schema_id"] != kratos.SchemaUserV1 || got["state"] != stateValue {
		t.Errorf("PUT dropped schema_id/state: %+v", got)
	}
	traits, _ := got["traits"].(map[string]any)
	if traits[traitEmail] != opEmail {
		t.Errorf("PUT changed email to %v, want preserved op@example.com", traits[traitEmail])
	}
	if traits[traitName] != "Renamed" {
		t.Errorf("PUT traits = %+v, want name=Renamed", traits)
	}
	if _, ok := traits[metaOperator]; ok {
		t.Errorf("PUT wrote operator into traits, where self-service can write it: %+v", traits)
	}
	meta, _ := got["metadata_public"].(map[string]any)
	if meta[metaOperator] != true || meta["org_id"] != "org-1" {
		t.Errorf("PUT metadata_public = %+v, want operator and org_id kept", meta)
	}
	if updated.Name.Value != "Renamed" || !updated.Operator.Value {
		t.Errorf("returned identity = %+v, want name=Renamed operator=true", updated)
	}
}
