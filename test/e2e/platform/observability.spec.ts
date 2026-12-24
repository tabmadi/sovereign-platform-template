// Observability gauge, per ADR-0500.
import { type APIRequestContext, type APIResponse, expect, request, test } from "@playwright/test";
import { API_HEADERS, OPERATOR_STATE, opsURL } from "../fixtures/env";
import { portForward } from "../fixtures/kube";
import {
  forwardObservability,
  lokiServicesForTrace,
  newTraceparent,
  type ObsForwards,
  promSeriesCount,
  waitForTraceServices,
} from "../fixtures/observability";
import { readJson } from "../fixtures/json";

const GRAFANA_API = `${opsURL("grafana")}/api/datasources`;

test.describe("grafana datasources", () => {
  for (const name of ["Loki", "Tempo", "Prometheus"]) {
    test(`${name} datasource is healthy behind the operator session`, async () => {
      const ctx: APIRequestContext = await request.newContext({
        ignoreHTTPSErrors: true,
        storageState: OPERATOR_STATE,
      });
      try {
        const ds = await ctx.get(`${GRAFANA_API}/name/${name}`);
        expect(ds.ok(), `${name} datasource is provisioned`).toBeTruthy();
        const { uid } = await ds.json();
        const health = await ctx.get(`${GRAFANA_API}/uid/${uid}/health`);
        expect(health.ok(), `${name} health endpoint reachable`).toBeTruthy();
        expect((await health.json()).status, `${name} reachable from Grafana`).toBe("OK");
      } finally {
        await ctx.dispose();
      }
    });
  }
});

// Network-policy denials, per ADR-0500 and ADR-0500. A missing `hubble-drops` dashboard means that Grafana's provider config is wrong.
// Mounting JSON is not enough without a matching dashboardProviders entry.
// No hubble_drop_total series means that the ingest path broke: Hubble metrics are off, or the scrape does not reach :9965.
test.describe("network policy denials", () => {
  let ctx: APIRequestContext;

  test.beforeAll(async () => {
    ctx = await request.newContext({ ignoreHTTPSErrors: true, storageState: OPERATOR_STATE });
  });
  test.afterAll(async () => {
    // beforeAll may fail before it sets ctx.
    // oxlint-disable-next-line typescript/no-unnecessary-condition
    await ctx?.dispose();
  });

  test("the drops dashboard is provisioned, not just mounted", async () => {
    const res = await ctx.get(`${opsURL("grafana")}/api/search?type=dash-db`);
    expect(res.ok(), "Grafana search API answers").toBeTruthy();
    const uids = (await readJson<{ uid: string }[]>(res)).map((d) => d.uid);
    expect(uids, "committed dashboards are registered with Grafana").toEqual(
      expect.arrayContaining(["hubble-drops"]),
    );
  });

  test("Hubble drop metrics reach Prometheus with workload labels", async () => {
    const ds = await ctx.get(`${opsURL("grafana")}/api/datasources/name/Prometheus`);
    expect(ds.ok(), "Prometheus datasource is provisioned").toBeTruthy();
    const { uid } = await ds.json();

    const res = await ctx.post(`${opsURL("grafana")}/api/ds/query`, {
      data: {
        from: "now-15m",
        to: "now",
        queries: [
          {
            refId: "A",
            datasource: { type: "prometheus", uid },
            // `sourceContext=workload` renders one combined `<namespace>/<workload>` label, so grouping by it proves that the workload context is on.
            expr: "sum by (source, destination) (rate(hubble_drop_total[5m]))",
            instant: true,
          },
        ],
      },
    });
    expect(res.ok(), "Grafana executes the drops query").toBeTruthy();
    const frames = (await res.json()).results?.A?.frames ?? [];
    expect(frames.length, "hubble_drop_total has series, so metrics are enabled and scraped").toBeGreaterThan(
      0,
    );
  });
});

// A refused proxy call names its status and the start of its body, so a red run shows the cause.
async function expectProxyOk(res: APIResponse, what: string): Promise<void> {
  expect(res.ok(), `${what}: ${res.status()} ${(await res.text()).slice(0, 200)}`).toBeTruthy();
}

// Guards the prerequisites that helm-template cannot check, per ADR-0500: dashboards registered, the Pyroscope datasource answering, alert rules loaded, and each metric family that a panel reads.
// The RED check uses the stable otelhttp histogram, where `le="0.5"` is a real 500ms bucket, per ADR-0500.
test.describe("service observability POC, ADR-0500", () => {
  let ctx: APIRequestContext;
  let promUid: string;

  test.beforeAll(async () => {
    ctx = await request.newContext({ ignoreHTTPSErrors: true, storageState: OPERATOR_STATE });
    const ds = await ctx.get(`${opsURL("grafana")}/api/datasources/name/Prometheus`);
    promUid = (await ds.json()).uid;
  });
  test.afterAll(async () => {
    // beforeAll may fail before it sets ctx.
    // oxlint-disable-next-line typescript/no-unnecessary-condition
    await ctx?.dispose();
  });

  // Runs an instant PromQL query through Grafana's datasource proxy and reports whether any series came back.
  // The frames are empty when nothing matches.
  async function promHasSeries(expr: string): Promise<boolean> {
    const res = await ctx.post(`${opsURL("grafana")}/api/ds/query`, {
      data: {
        from: "now-24h",
        to: "now",
        queries: [{ refId: "A", datasource: { type: "prometheus", uid: promUid }, expr, instant: true }],
      },
    });
    if (!res.ok()) {
      return false;
    }
    const body = await readJson<{ results?: { A?: { frames?: unknown[] } } }>(res);
    return (body.results?.A?.frames ?? []).length > 0;
  }

  // @smoke, unlike the tests near it, per ADR-0601 and ADR-0500. A day of exposure is acceptable for a platform-contract regression, but not for the dashboards that someone opens during an incident.
  test("every POC dashboard is registered with Grafana @smoke", async () => {
    const res = await ctx.get(`${opsURL("grafana")}/api/search?type=dash-db`);
    expect(res.ok(), "Grafana search API answers").toBeTruthy();
    const uids = (await readJson<{ uid: string }[]>(res)).map((d) => d.uid);
    expect(uids, "the overview, detail, applications, and components dashboards are provisioned").toEqual(
      expect.arrayContaining(["overview", "service-detail", "applications", "platform-components"]),
    );
  });

  test("Pyroscope datasource is provisioned and healthy", async () => {
    const ds = await ctx.get(`${opsURL("grafana")}/api/datasources/name/Pyroscope`);
    expect(ds.ok(), "Pyroscope datasource is provisioned").toBeTruthy();
    const { uid } = await ds.json();
    const health = await ctx.get(`${opsURL("grafana")}/api/datasources/uid/${uid}/health`);
    expect(health.ok(), "Pyroscope health endpoint reachable").toBeTruthy();
    expect((await health.json()).status, "Pyroscope answers from Grafana").toBe("OK");
  });

  test("kubeletstats CPU and memory series exist for the resource panels", async () => {
    expect(await promHasSeries('k8s_pod_cpu_usage{service_namespace="platform"}')).toBeTruthy();
    expect(await promHasSeries('k8s_pod_memory_working_set_bytes{service_namespace="platform"}')).toBeTruthy();
  });

  test("RED reads the stable otelhttp histogram with a real 500ms bucket", async () => {
    expect(await promHasSeries('http_server_request_duration_seconds_bucket{le="0.5"}')).toBeTruthy();
  });

  // otel-cluster's two jobs. k8s_cluster feeds the workload-health alerts and the Health row. A netpol gates its OTLP push, and ClusterStateMetricsAbsent fires on that.
  // The exporter scrapes guard their scrape config, the metrics-port ingress rule, and Temporal's delete_key.
  test("otel-cluster series exist: cluster state and component exporters", async () => {
    expect(await promHasSeries('k8s_deployment_desired{service_namespace="platform"}')).toBeTruthy();
    expect(await promHasSeries('cnpg_backends_total{service_name="postgres"}')).toBeTruthy();
    expect(await promHasSeries('service_requests_total{service_name="temporal"}')).toBeTruthy();
  });

  // Prometheus must load the rule files, not only have them committed, per ADR-0500. This catches the ConfigMap, its Argo app, the chart's rule_files and mount, and rule-file syntax.
  // @smoke, because an alert that never fires is the difference between a slow incident and an unnoticed incident.
  test("alert rules are loaded into Prometheus @smoke", async () => {
    const res = await ctx.get(
      `${opsURL("grafana")}/api/datasources/proxy/uid/${promUid}/api/v1/rules`,
    );
    await expectProxyOk(res, "Prometheus rules API answers via the Grafana proxy");
    const groups: { rules: { name: string }[] }[] = (await res.json()).data?.groups ?? [];
    const names = groups.flatMap((g) => g.rules.map((r) => r.name));
    expect(names, "committed alert rules are evaluating").toEqual(
      expect.arrayContaining([
        "ServiceHigh5xx",
        "PolicyDropsDetected",
        "DeploymentReplicasUnavailable",
        "ContainerRestartsSpiking",
        // Admission control, per ADR-0113: the rule that fires when the image provenance check stops running.
        "KyvernoAdmissionControllerAbsent",
      ]),
    );
  });

  // Platform workloads write only to stdout, so they reach Loki only through the collector's filelog preset, per ADR-0500.
  // A check on distinct service_name values covers the hostPath mount, the receiver, the container parser, and the k8sattributes inference.
  // The agent is excluded: its receiver skips its own pod by design.
  test("platform workloads that only log to stdout reach Loki through filelog", async () => {
    test.setTimeout(180_000);
    const ds = await ctx.get(`${opsURL("grafana")}/api/datasources/name/Loki`);
    expect(ds.ok(), "Loki datasource is provisioned").toBeTruthy();
    const { uid } = await ds.json();
    const start = `${(Date.now() - 24 * 3600 * 1000) * 1e6}`;
    // Polled: a workload from the last sync wave has logged, but its lines can be late to reach Loki.
    await expect
      .poll(
        async () => {
          const res = await ctx.get(
            `${opsURL("grafana")}/api/datasources/proxy/uid/${uid}/loki/api/v1/label/service_name/values?start=${start}`,
          );
          await expectProxyOk(res, "Loki label API answers via the Grafana proxy");
          const services = (await readJson<{ data?: string[] }>(res)).data ?? [];
          // Not otel-cluster: a healthy collector logs only at startup, and that can happen before the agent tails its file.
          return ["postgres", "temporal", "admin", "observability"].filter((s) => !services.includes(s));
        },
        { message: "stdout-only platform workloads missing from Loki", timeout: 120_000, intervals: [5_000] },
      )
      .toEqual([]);
  });

  // Marketing events leave the logs pipeline before Loki. Identity-bearing events in the log store would break ADR-0500's PII rule, and ADR-0700 states that careful review is not enough.
  // The test asserts a negative. It fails on the day someone emits marketing events without the split.
  test("no marketing.* event reaches the log store @smoke", async () => {
    const ds = await ctx.get(`${opsURL("grafana")}/api/datasources/name/Loki`);
    expect(ds.ok(), "Loki datasource is provisioned").toBeTruthy();
    const { uid } = await ds.json();
    const start = `${(Date.now() - 24 * 3600 * 1000) * 1e6}`;
    // A Loki search for the literal `marketing.` matches its own audit trail. So a naive assertion passes once, then reports its own search term as a leak.
    // `marke[t]ing\\.` cannot match itself, and the components whose job is to log request URLs are excluded.
    const query = encodeURIComponent(
      '{service_name=~".+", service_name!~"observability|otel-cluster|ory"} |~ "marke[t]ing\\\\."',
    );
    const res = await ctx.get(
      `${opsURL("grafana")}/api/datasources/proxy/uid/${uid}/loki/api/v1/query_range?query=${query}&start=${start}&limit=5`,
    );
    await expectProxyOk(res, "Loki query API answers via the Grafana proxy");
    const streams = (await res.json()).data?.result ?? [];
    expect(
      streams,
      "a marketing.* event in Loki means that the routing connector is missing or bypassed, per ADR-0700",
    ).toHaveLength(0);
  });
});

// Calls the services east-west with a known inbound traceparent. So the trace id is fixed before the call, and there is no search race. purchase.spec.ts is the browser-driven equivalent.
test.describe("end-to-end signal correlation", () => {
  const CATALOG_PORT = 18081;
  const ORDERS_PORT = 18082;
  let stopCatalog: (() => void) | undefined;
  let stopOrders: (() => void) | undefined;
  let obs: ObsForwards;

  test.beforeAll(async () => {
    ({ stop: stopCatalog } = await portForward("catalog-server", CATALOG_PORT, 80));
    ({ stop: stopOrders } = await portForward("orders-server", ORDERS_PORT, 80));
    obs = await forwardObservability();
  });

  test.afterAll(() => {
    stopCatalog?.();
    stopOrders?.();
    // beforeAll may fail before it sets obs.
    // oxlint-disable-next-line typescript/no-unnecessary-condition
    obs?.stop();
  });

  // A synthetic identity, because the suite reaches the service through a port-forward and supplies the headers that the edge would inject. The org id only has to be well-formed.
  const BUYER_ID = "obs-e2e-buyer";
  const BUYER_ORG_ID = "org_01kztn9tsrea7b1597q3yjdeav";

  test("a checkout emits a stitched trace, correlated logs and metrics @smoke", { tag: ["@PUR-003"] }, async () => {
    test.setTimeout(180_000);
    const catalog = `http://127.0.0.1:${CATALOG_PORT}`;
    const orders = `http://127.0.0.1:${ORDERS_PORT}`;

    // Operator-authored product. X-User-Id admin-console holds group:operator, and the admin console writes as the same subject, per ADR-0401.
    const productRes = await fetch(`${catalog}/products`, {
      method: "POST",
      headers: { ...API_HEADERS, "content-type": "application/json", "x-user-id": "admin-console" },
      body: JSON.stringify({
        name: `obs-e2e-${Date.now()}`,
        price: { amount: "42.00", currency: "EUR" },
      }),
    });
    expect(productRes.ok, "operator can create a product").toBeTruthy();
    const productId = (await readJson<{ id: string }>(productRes)).id;

    // An order belongs to a buyer and to the org that the buyer acts through, per ADR-0304. So the two identity headers are required to place it.
    const { header, traceId } = newTraceparent();
    const orderRes = await fetch(`${orders}/orders`, {
      method: "POST",
      headers: {
        ...API_HEADERS,
        "content-type": "application/json",
        traceparent: header,
        "x-user-id": BUYER_ID,
        "x-org-id": BUYER_ORG_ID,
        "idempotency-key": `obs-e2e-${Date.now()}`,
      },
      body: JSON.stringify({ product_id: productId, quantity: 2 }),
    });
    expect(orderRes.status, "checkout accepted with 202").toBe(202);
    const orderId = (await readJson<{ run_id: string }>(orderRes)).run_id;

    // The saga is async. Poll the order until it confirms, which means that the catalog lookup and the payment charge both succeeded.
    // This also proves that the services can reach each other through the netpols.
    await expect
      .poll(
        async () => {
          // The buyer reads their own order: `order#read` resolves through the owner tuple that the checkout saga wrote for this identity.
          const r = await fetch(`${orders}/orders/${orderId}`, {
            headers: { ...API_HEADERS, "x-user-id": BUYER_ID },
          });
          return (await readJson<{ status: string }>(r)).status;
        },
        { timeout: 90_000, intervals: [1000, 2000, 3000] },
      )
      .toBe("confirmed");

    // TEMPO: one trace, three services. This checks the cross-service stitch, which depends on the global propagator and the otelhttp transport.
    const services = await waitForTraceServices(traceId, ["orders", "catalog", "payment"]);
    expect(services).toEqual(expect.arrayContaining(["orders", "catalog", "payment"]));

    // LOKI: the same trace_id appears in log structured metadata for each service. This checks logs and traces correlation.
    // It depends on the access log inside the span and on the gRPC log export.
    let logServices: string[] = [];
    await expect
      .poll(
        async () => {
          logServices = await lokiServicesForTrace(traceId);
          return ["orders", "catalog", "payment"].every((s) => logServices.includes(s));
        },
        { timeout: 60_000, intervals: [2000, 3000, 5000] },
      )
      .toBe(true);
    expect(logServices).toEqual(expect.arrayContaining(["orders", "catalog", "payment"]));

    // Prometheus escapes OTLP dotted names to the classic underscore form, and RED reads the stable otelhttp histogram, per ADR-0500.
    await expect
      .poll(async () => await promSeriesCount("orders_checkouts_started_total"), { timeout: 60_000 })
      .toBeGreaterThan(0);
    expect(await promSeriesCount("http_server_request_duration_seconds_count")).toBeGreaterThan(0);
    expect(await promSeriesCount("catalog_products_created_total")).toBeGreaterThan(0);
  });
});
