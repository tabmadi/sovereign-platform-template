// The catalogue slice for a NextIntlClientProvider, per ADR-0400. See client-namespaces.ts.
import "server-only";
import type { AbstractIntlMessages } from "next-intl";
import { getMessages } from "next-intl/server";

export async function clientMessages(namespaces: readonly string[]): Promise<AbstractIntlMessages> {
  const all = await getMessages();
  return Object.fromEntries(namespaces.map((name) => [name, all[name] ?? {}]));
}
