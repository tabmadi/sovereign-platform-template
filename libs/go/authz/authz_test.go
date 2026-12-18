package authz

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// storeID is a valid ULID, because the SDK rejects any other store ID.
const storeID = "01HVMBZ5V7Q4WZ3K8D2N6PX9RT"

// fakeFGA answers the three OpenFGA calls that the wrapper makes: list stores, check, and write.
type fakeFGA struct {
	mu        sync.Mutex
	stores    []map[string]string
	allowed   bool
	writeCode string // an OpenFGA error code for a write, or empty for success
	lists     int
	checks    []map[string]any
}

func (f *fakeFGA) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/stores":
		f.lists++
		reply(w, http.StatusOK, map[string]any{"stores": f.stores, "continuation_token": ""})
	case strings.HasSuffix(r.URL.Path, "/check"):
		var body map[string]any
		err := json.NewDecoder(r.Body).Decode(&body)
		if err != nil {
			reply(w, http.StatusBadRequest, map[string]string{"code": "validation_error", "message": err.Error()})
			return
		}
		f.checks = append(f.checks, body)
		reply(w, http.StatusOK, map[string]bool{"allowed": f.allowed})
	case strings.HasSuffix(r.URL.Path, "/write") && f.writeCode != "":
		reply(w, http.StatusBadRequest, map[string]string{"code": f.writeCode, "message": "rejected"})
	case strings.HasSuffix(r.URL.Path, "/write"):
		reply(w, http.StatusOK, map[string]string{})
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}

func reply(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	err := json.NewEncoder(w).Encode(body)
	if err != nil {
		panic(err)
	}
}

// newFGA starts the fake and connects the wrapper to it.
func newFGA(t *testing.T, fake *fakeFGA, pinned string) *fga {
	t.Helper()
	srv := httptest.NewServer(fake)
	t.Cleanup(srv.Close)
	f, err := connect(srv.URL, "test-key", pinned)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	return f
}

func platformStore() []map[string]string {
	return []map[string]string{{"id": storeID, "name": storeName}}
}

func TestConnectNeedsAKey(t *testing.T) {
	t.Parallel()
	_, err := connect("http://openfga.invalid", "", "")
	if err == nil {
		t.Fatal("connect with no key succeeded, want an error")
	}
}

func TestAllowedDiscoversTheStoreOnce(t *testing.T) {
	t.Parallel()
	fake := &fakeFGA{stores: platformStore(), allowed: true}
	f := newFGA(t, fake, "")
	for range 2 {
		ok, err := f.Allowed(context.Background(), "user:alice", "read", "order:1")
		if err != nil || !ok {
			t.Fatalf("Allowed = %v, %v, want true, nil", ok, err)
		}
	}
	if fake.lists != 1 {
		t.Errorf("listed stores %d times, want 1: a found store is pinned", fake.lists)
	}
	if got := fake.checks[0]["tuple_key"]; got == nil {
		t.Fatalf("the check carried no tuple: %v", fake.checks[0])
	}
}

func TestAllowedReturnsADenial(t *testing.T) {
	t.Parallel()
	f := newFGA(t, &fakeFGA{stores: platformStore()}, "")
	ok, err := f.Allowed(context.Background(), "user:bob", "write", "order:1")
	if err != nil || ok {
		t.Fatalf("Allowed = %v, %v, want false, nil", ok, err)
	}
}

func TestAMissingStoreIsRetried(t *testing.T) {
	t.Parallel()
	fake := &fakeFGA{}
	f := newFGA(t, fake, "")
	_, err := f.Allowed(context.Background(), "user:alice", "read", "order:1")
	if err == nil || !strings.Contains(err.Error(), "seed Job") {
		t.Fatalf("err = %v, want the store-not-found error", err)
	}
	// The seed Job can still be creating the store, so a failed discovery is not cached.
	fake.mu.Lock()
	fake.stores = platformStore()
	fake.mu.Unlock()
	_, err = f.Allowed(context.Background(), "user:alice", "read", "order:1")
	if err != nil {
		t.Fatalf("second Allowed: %v, want the store found", err)
	}
	if fake.lists != 2 {
		t.Errorf("listed stores %d times, want 2", fake.lists)
	}
}

func TestAPinnedStoreIsNeverDiscovered(t *testing.T) {
	t.Parallel()
	fake := &fakeFGA{allowed: true}
	f := newFGA(t, fake, storeID)
	_, err := f.Allowed(context.Background(), "user:alice", "read", "order:1")
	if err != nil {
		t.Fatalf("Allowed: %v", err)
	}
	if fake.lists != 0 {
		t.Errorf("listed stores %d times, want 0 with OPENFGA_STORE_ID set", fake.lists)
	}
}

func TestWritesAreIdempotent(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name      string
		writeCode string
		wantErr   bool
	}{
		{"a new tuple is written", "", false},
		{"an existing tuple is success", "write_failed_due_to_invalid_input", false},
		{"any other rejection is an error", "validation_error", true},
	}
	for _, tc := range cases {
		t.Run(
			tc.name,
			func(t *testing.T) {
				t.Parallel()
				f := newFGA(t, &fakeFGA{stores: platformStore(), writeCode: tc.writeCode}, "")
				for name, write := range map[string]func(context.Context, string, string, string) error{
					"Grant": f.Grant, "Revoke": f.Revoke,
				} {
					err := write(context.Background(), "user:alice", "owner", "order:1")
					if (err != nil) != tc.wantErr {
						t.Errorf("%s err = %v, want an error: %v", name, err, tc.wantErr)
					}
				}
			},
		)
	}
}
