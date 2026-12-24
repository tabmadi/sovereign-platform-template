package httpmw

import (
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
