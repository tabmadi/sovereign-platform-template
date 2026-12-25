// Package httpmw provides the default HTTP middleware: a tracing span, RED metrics, and a structured access log,
// per ADR-0500.
package httpmw

import (
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"strconv"
	"time"

	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"

	"github.com/tabmadi/sovereign-platform-template/libs/go/authmw"
	"github.com/tabmadi/sovereign-platform-template/libs/go/buildinfo"
)

// Chain wraps h with tracing, RED metrics, and access logging. otelhttp's stable http.server.request.duration
// histogram owns RED, and the dashboards and the availability alert read it. otelhttp must wrap access, not the
// reverse: it creates the server span that the access log reads to add trace_id.
func Chain(h http.Handler, serviceName string) http.Handler {
	traced := otelhttp.NewHandler(access(apiVersion(h)), "http", otelhttp.WithServerName(serviceName))
	return version(traced)
}

// apiVersion echoes the contract date that a request sent, per ADR-0303. The generated server validates the date, so
// the echo is set only on a response below 400. `Vary` tells a cache that the date selects the response.
func apiVersion(next http.Handler) http.Handler {
	return http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			w.Header().Add("Vary", "Api-Version")
			date := r.Header.Get("Api-Version")
			if date == "" {
				next.ServeHTTP(w, r)
				return
			}
			next.ServeHTTP(&echoWriter{ResponseWriter: w, date: date}, r)
		},
	)
}

// echoWriter sets the echo of the date just before the status line, when the status is a success.
type echoWriter struct {
	http.ResponseWriter

	date  string
	wrote bool
}

func (e *echoWriter) WriteHeader(code int) {
	if !e.wrote && code < http.StatusBadRequest {
		e.ResponseWriter.Header().Set("Api-Version", e.date)
	}
	e.wrote = true
	e.ResponseWriter.WriteHeader(code)
}

// Unwrap lets http.ResponseController reach the writer below, so a server-sent stream can still flush.
func (e *echoWriter) Unwrap() http.ResponseWriter { return e.ResponseWriter }

func (e *echoWriter) Write(b []byte) (int, error) {
	if !e.wrote {
		e.WriteHeader(http.StatusOK)
	}
	n, err := e.ResponseWriter.Write(b)
	if err != nil {
		return n, fmt.Errorf("write response: %w", err)
	}
	return n, nil
}

// version adds the running binary's identity to every response, per ADR-0112. A client,
// such as the frontend, a curl, or DevOps, can then confirm which build answered without
// trusting the deploy pipeline. It is outermost, so the headers are set before any write.
func version(next http.Handler) http.Handler {
	return http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-App-Version", buildinfo.Version)
			w.Header().Set("X-App-Revision", buildinfo.SHA)
			next.ServeHTTP(w, r)
		},
	)
}

type statusWriter struct {
	http.ResponseWriter

	status int
}

func (s *statusWriter) WriteHeader(c int) { s.status = c; s.ResponseWriter.WriteHeader(c) }

// access logs one line for each request. A call of the admin console also names the operator who acted, per ADR-0401.
func access(next http.Handler) http.Handler { return accessTo(next, slog.Default) }

func accessTo(next http.Handler, logger func() *slog.Logger) http.Handler {
	return http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
			start := time.Now()
			next.ServeHTTP(sw, r)
			attrs := []slog.Attr{
				slog.String("method", r.Method),
				slog.String("path", r.URL.Path),
				slog.Int("status", sw.status),
				slog.String("duration", strconv.FormatFloat(time.Since(start).Seconds(), 'f', 6, 64)),
			}
			acting := authmw.Read(r.Header).ActingUser
			if acting != "" {
				attrs = append(attrs, slog.String("acting_user", acting))
			}
			logger().LogAttrs(r.Context(), slog.LevelInfo, "http", attrs...)
		},
	)
}

// ListenAddr is `:8080` in the cluster. The chart's containerPort, the edge IngressRoute, and the NetworkPolicies
// all assume it. PORT overrides it for host-native runs. There each service binds its registered port from
// scripts/lib/ports.sh, per ADR-0205, so more than one service can run at a time.
func ListenAddr() string {
	p := os.Getenv("PORT")
	if p != "" {
		return ":" + p
	}
	return ":8080"
}
