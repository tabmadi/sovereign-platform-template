package apierr

import (
	"bytes"
	"context"
	"log/slog"
	"strings"
	"testing"
)

func TestARefusedRequestIsASecurityEvent(t *testing.T) {
	t.Parallel()
	var out bytes.Buffer
	log := slog.New(slog.NewJSONHandler(&out, nil))
	logRefused(context.Background(), log, Forbidden("not an operator"))
	logRefused(context.Background(), log, NotFound("order"))
	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 1 || !strings.Contains(lines[0], `"event.type":"security"`) ||
		!strings.Contains(lines[0], `"status":403`) {
		t.Fatalf("want one security event for the 403 and none for the 404, got %q", out.String())
	}
}
