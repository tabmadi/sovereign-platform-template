// The common-password check of Kratos, per ADR-0304. Kratos calls `https://<haveibeenpwned_host>/range/<prefix>` with
// the first five hex digits of the SHA-1 of a new password, and reads `SUFFIX:COUNT` lines. The list ships in the image,
// so the check needs no egress. `just common-passwords` rebuilds it.
import commonPasswords from "@/lib/auth/common-passwords.json" with { type: "json" };

const PREFIX = /^[0-9A-F]{5}$/u;

// The file holds lowercase hex, and the range API speaks uppercase.
const byPrefix = new Map<string, string[]>();
for (const hash of commonPasswords) {
  const upper = hash.toUpperCase();
  const key = upper.slice(0, 5);
  byPrefix.set(key, [...(byPrefix.get(key) ?? []), `${upper.slice(5)}:1`]);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ prefix: string }> },
): Promise<Response> {
  const prefix = (await params).prefix.toUpperCase();
  if (!PREFIX.test(prefix)) {
    return new Response("Send five hex digits.", { status: 400 });
  }
  return new Response((byPrefix.get(prefix) ?? []).join("\n"), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=86400",
    },
  });
}
