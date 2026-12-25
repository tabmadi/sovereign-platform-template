// The identity headers of a call from the console to a service, per ADR-0401 and ADR-0304.

// The services trust this fixed subject for writes. The OpenFGA seed grants it group:operator.
export const CONSOLE_SUBJECT = "admin-console";

/** The console's subject, and the operator that the edge named in X-User-Id as X-Acting-User. */
export function identityHeaders(operator: string | null): Record<string, string> {
  const headers: Record<string, string> = { "X-User-Id": CONSOLE_SUBJECT };
  if (operator) {
    headers["X-Acting-User"] = operator;
  }
  return headers;
}
