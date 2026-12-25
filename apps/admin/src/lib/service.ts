// The calls from the console server to the service APIs, east-west on each server port, per ADR-0401.
// They never pass the `/api` edge. The browser never calls a service.
import "server-only";
import { API_VERSION } from "@libs/api-version";
import { headers as requestHeaders } from "next/headers";
import { isRecord, messageOf } from "./form";
import { identityHeaders } from "./identity";

/** The base URL of one service. ADMIN_SERVICE_URL names `{service}` once, and the default is the in-cluster address. */
export function serviceURL(service: string): string {
  const template =
    process.env["ADMIN_SERVICE_URL"] ?? "http://{service}-server.platform.svc.cluster.local";
  return template.replace("{service}", service);
}

export type Result = { ok: true; data: unknown } | { ok: false; error: string };

export async function call(
  service: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<Result> {
  // The edge puts the operator in X-User-Id of the request to the console.
  const operator = (await requestHeaders()).get("x-user-id");
  const headers: Record<string, string> = {
    ...identityHeaders(operator),
    Accept: "application/json",
    "Api-Version": API_VERSION,
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  let res: Response;
  try {
    res = await fetch(`${serviceURL(service)}${path}`, {
      method: method.toUpperCase(),
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store",
    });
  } catch (err) {
    return { ok: false, error: `${service} is not reachable: ${messageOf(err)}` };
  }
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // A body that is not JSON stays text.
  }
  if (!res.ok) {
    // A problem+json body names the reason in `detail` or `title`, per ADR-0303.
    const detail = isRecord(data) ? (data["detail"] ?? data["title"]) : undefined;
    const reason = (typeof detail === "string" ? detail : text).trim();
    return {
      ok: false,
      error: `${method.toUpperCase()} ${path} returned ${res.status}${reason ? `: ${reason}` : ""}`,
    };
  }
  return { ok: true, data };
}
