import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, newNonce, withNonce } from "./index";

describe("contentSecurityPolicy", () => {
  it("holds the directives of ASVS 5.0 V3.4.3 in production", () => {
    const csp = contentSecurityPolicy("abc", [], true);
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("unsafe-eval");
  });

  it("adds a connect origin and skips an empty one", () => {
    expect(contentSecurityPolicy("n", ["https://ingest.example", ""], true)).toContain(
      "connect-src 'self' https://ingest.example;",
    );
  });

  it("puts a fresh nonce on the request", () => {
    const a = newNonce();
    expect(a).not.toBe(newNonce());
    const headers = withNonce(new Headers({ cookie: "c=1" }), a, "x");
    expect(headers.get("x-nonce")).toBe(a);
    expect(headers.get("cookie")).toBe("c=1");
  });
});
