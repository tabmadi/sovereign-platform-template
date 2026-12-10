// The time report as CSV, per DSK-056.
import { reportEntries } from "@/lib/report";
import { load } from "@/lib/result";
import { forge } from "@/lib/server";
import { period, toCsv } from "@/lib/time";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const p = period(params.get("from"), params.get("to"), new Date());
  const data = await load(async () =>
    reportEntries(await forge("/time/report"), p.since, p.before),
  );
  if (!data.ok) {
    return new Response(`${data.reason}\n`, {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return new Response(toCsv(data.data), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="time-${p.from}-${p.to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
