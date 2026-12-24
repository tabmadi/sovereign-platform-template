// Package hydra is this service's client for the Hydra admin API. It reads the registration of a machine client.
package hydra

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"time"
)

// ErrNoOrg means that the registration of a client names no org, so the client acts for nobody.
var ErrNoOrg = errors.New("hydra: the client has no org")

// Admin is the admin-API client. The zero value is not usable, so call New.
type Admin struct {
	baseURL string
	http    *http.Client
}

// New reads the admin URL from the environment. Without it, New uses the in-cluster Service.
func New() *Admin {
	base := os.Getenv("HYDRA_ADMIN_URL")
	if base == "" {
		base = "http://ory-hydra-admin.platform.svc.cluster.local:4445"
	}
	return NewAt(base)
}

// NewAt builds a client for an explicit base URL, for a test that points at an httptest server.
func NewAt(baseURL string) *Admin {
	return &Admin{baseURL: baseURL, http: &http.Client{Timeout: 5 * time.Second}}
}

// OrgOf returns the org that the registration of a client names in its metadata, per ADR-0304.
func (a *Admin) OrgOf(ctx context.Context, clientID string) (string, error) {
	endpoint := a.baseURL + "/admin/clients/" + url.PathEscape(clientID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return "", fmt.Errorf("hydra: build request: %w", err)
	}
	resp, err := a.http.Do(req)
	if err != nil {
		return "", fmt.Errorf("hydra: get client: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("hydra: get client: status %d", resp.StatusCode)
	}
	var client struct {
		Metadata struct {
			OrgID string `json:"org_id"`
		} `json:"metadata"`
	}
	err = json.NewDecoder(resp.Body).Decode(&client)
	if err != nil {
		return "", fmt.Errorf("hydra: decode client: %w", err)
	}
	if client.Metadata.OrgID == "" {
		return "", ErrNoOrg
	}
	return client.Metadata.OrgID, nil
}
