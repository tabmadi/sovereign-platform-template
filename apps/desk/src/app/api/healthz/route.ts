// The probe route of the chart, per DSK-070. It reads no session and calls no forge.
export const dynamic = "force-dynamic";

export function GET(): Response {
  return new Response("ok\n", { status: 200, headers: { "Content-Type": "text/plain" } });
}
