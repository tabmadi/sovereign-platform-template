// Package apiversion holds the contract date that a first-party Go caller sends, per ADR-0303.
package apiversion

const (
	// Header carries the contract date of a caller.
	Header = "Api-Version"
	// Current is the date that a first-party Go caller sends. It is a date of the `ApiVersion` parameter in
	// `.config/shared-components.yaml`, and the TypeScript callers send the same date from `@libs/api-version`.
	Current = "2026-12-24"
)
