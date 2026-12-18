// The in-cluster Kratos public API, reached east-west by Service DNS and not through the edge.
// The edge would route this back to Oathkeeper, which is the component that asks the question.
export const KRATOS_PUBLIC =
  process.env["KRATOS_PUBLIC_URL"] ?? "http://ory-kratos-public.platform.svc.cluster.local";
