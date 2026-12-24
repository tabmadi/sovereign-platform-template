package apiversion

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// The date has three homes: this package, the enum of the shared parameter, and the TypeScript constant. This test
// keeps them equal, so a first-party caller never sends a date that the services reject.
func TestTheDateIsTheSameInEveryHome(t *testing.T) {
	t.Parallel()
	shared, err := os.ReadFile("../../../.config/shared-components.yaml")
	if err != nil {
		t.Fatal(err)
	}
	enum := regexp.MustCompile(`(?s)ApiVersion:.*?enum: \[([^\]]*)\]`).FindSubmatch(shared)
	if enum == nil || !strings.Contains(string(enum[1]), `"`+Current+`"`) {
		t.Fatalf("the ApiVersion enum of shared-components.yaml does not list %s", Current)
	}
	ts, err := os.ReadFile("../../ts/api-version/index.ts")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(ts), `export const API_VERSION = "`+Current+`";`) {
		t.Fatalf("libs/ts/api-version does not send %s", Current)
	}
}
