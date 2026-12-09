package dbmw

import (
	"testing"

	"github.com/jackc/pgx/v5"
)

func TestPoolConfigKeepsAtLeastMinPoolConns(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name string
		dsn  string
		want int32
	}{
		{"below the floor", "postgres://u@localhost/db?pool_max_conns=4", minPoolConns},
		{"above the floor", "postgres://u@localhost/db?pool_max_conns=40", 40},
	}
	for _, c := range cases {
		t.Run(
			c.name,
			func(t *testing.T) {
				t.Parallel()
				cfg, err := poolConfig(c.dsn)
				if err != nil {
					t.Fatal(err)
				}
				if cfg.MaxConns != c.want {
					t.Fatalf("MaxConns = %d, want %d", cfg.MaxConns, c.want)
				}
			},
		)
	}
}

// A mode that binds a statement parsed in an earlier round trip fails behind PgBouncer, per ADR-0300.
func TestPoolConfigParsesInTheExecuteRoundTrip(t *testing.T) {
	t.Parallel()
	cfg, err := poolConfig("postgres://u@localhost/db")
	if err != nil {
		t.Fatal(err)
	}
	if got := cfg.ConnConfig.DefaultQueryExecMode; got != pgx.QueryExecModeCacheDescribe {
		t.Fatalf("DefaultQueryExecMode = %v, want QueryExecModeCacheDescribe", got)
	}
}
