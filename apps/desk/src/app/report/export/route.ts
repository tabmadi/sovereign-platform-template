// The time report as CSV, exactly as shown: the entries, or the grid, per DSK-084.
import { loadReport } from "@/lib/report";
import { buckets, grid, gridCsv } from "@/lib/report-view";
import { load } from "@/lib/result";
import { forge } from "@/lib/server";
import { entriesCsv } from "@/lib/time";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const data = await load(async () => await loadReport(await forge("/report"), params, new Date()));
  if (!data.ok) {
    return new Response(`${data.reason}\n`, {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const { query, shown } = data.data;
  const asGrid = params.get("as") === "grid";
  const cols = buckets(query.since, query.before);
  const body = asGrid
    ? gridCsv(grid(shown, query.group, cols), cols, query.group)
    : entriesCsv(shown);
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="time-${asGrid ? "grid" : "entries"}-${query.from}-${query.to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
