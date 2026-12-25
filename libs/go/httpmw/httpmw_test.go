package httpmw

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
)

func serve(t *testing.T, status int, date string) *httptest.ResponseRecorder {
	t.Helper()
	h := apiVersion(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(status) }))
	r := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/products", nil)
	if date != "" {
		r.Header.Set("Api-Version", date)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestASuccessEchoesTheDateAndVaries(t *testing.T) {
	t.Parallel()
	w := serve(t, http.StatusOK, "2026-12-24")
	if got := w.Header().Get("Api-Version"); got != "2026-12-24" {
		t.Fatalf("echo = %q", got)
	}
	if got := w.Header().Get("Vary"); got != "Api-Version" {
		t.Fatalf("vary = %q", got)
	}
}

func TestAnErrorDoesNotEchoTheDate(t *testing.T) {
	t.Parallel()
	w := serve(t, http.StatusBadRequest, "1999-01-01")
	if got := w.Header().Get("Api-Version"); got != "" {
		t.Fatalf("echo on an error = %q", got)
	}
	if got := w.Header().Get("Vary"); got != "Api-Version" {
		t.Fatalf("vary = %q", got)
	}
}

func TestNoDateMeansNoEcho(t *testing.T) {
	t.Parallel()
	w := serve(t, http.StatusOK, "")
	if got := w.Header().Get("Api-Version"); got != "" {
		t.Fatalf("echo without a date = %q", got)
	}
}

const operator = "op-1"

// AUZ-015 and AUZ-016.
func TestAccessLogNamesTheActingOperator(t *testing.T) {
	t.Parallel()

	tests := map[string]struct {
		userID, acting, want string
	}{
		"AUZ-015 the console names the operator":  {"admin-console", operator, operator},
		"AUZ-016 another caller cannot name one":  {"u1", operator, ""},
		"AUZ-015 a console call with no operator": {"admin-console", "", ""},
	}
	for name, tc := range tests {
		t.Run(
			name,
			func(t *testing.T) {
				t.Parallel()
				var buf bytes.Buffer
				logger := slog.New(slog.NewJSONHandler(&buf, nil))
				done := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
				h := accessTo(done, func() *slog.Logger { return logger })
				r := httptest.NewRequestWithContext(t.Context(), http.MethodDelete, "/products/p1", nil)
				r.Header.Set("X-User-Id", tc.userID)
				r.Header.Set("X-Acting-User", tc.acting)
				h.ServeHTTP(httptest.NewRecorder(), r)
				var line map[string]any
				err := json.Unmarshal(buf.Bytes(), &line)
				if err != nil {
					t.Fatal(err)
				}
				got, _ := line["acting_user"].(string)
				if got != tc.want {
					t.Errorf("acting_user = %q, want %q", got, tc.want)
				}
			},
		)
	}
}
