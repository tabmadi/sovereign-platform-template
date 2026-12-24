import contract from "../../../../../public/devportal/openapi/public.json" with { type: "json" };

// The public contract, per ADR-0303 and ADR-0306: the `public` operations of every service, anonymous, because an
// outside party reads it before it has a credential. `just gen` writes the file. The internal one stays behind the
// devportal gate.
export function GET(): Response {
  return Response.json(contract, { headers: { "cache-control": "public, max-age=300" } });
}
