// The Content-Security-Policy of the first-party Next.js apps, per ADR-0400. One builder, so no app drifts from the
// directives of OWASP ASVS 5.0 V3.4.3: a nonce for scripts, `object-src 'none'`, and `base-uri 'none'`.

/** A fresh nonce of 128 bits, in base64. */
export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/**
 * The policy of one response. `connect` adds origins to `connect-src`.
 * `next dev` injects inline scripts with no nonce and needs eval, so a dev server gets a policy that allows inline code.
 */
export function contentSecurityPolicy(
  nonce: string,
  connect: string[] = [],
  production = process.env["NODE_ENV"] === "production",
): string {
  const scriptSrc = production
    ? ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"]
    : ["'self'", "'unsafe-inline'", "'unsafe-eval'"];
  return [
    "default-src 'self'",
    `script-src ${scriptSrc.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    `connect-src ${["'self'", ...connect.filter(Boolean)].join(" ")}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** The request headers that carry the nonce. Next.js reads it from the policy, and a layout reads `x-nonce`. */
export function withNonce(request: Headers, nonce: string, csp: string): Headers {
  const headers = new Headers(request);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  return headers;
}
