// Panel route-group layout, per ADR-0400. It exists to place the client-state providers on this group only.
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { SignOut } from "@/components/auth/sign-out";
import { clientMessages } from "@/i18n/client-messages";
import { CLIENT_NAMESPACES } from "@/i18n/client-namespaces";
import { PanelProviders } from "./providers";

// Every route here fetches live data through the edge, so none can be prerendered. Without this, `next build` fails and names the missing variable, not the prerender.
// An origin at build time would bake one environment's host into an image that is promoted by digest, per ADR-0112.
export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider messages={await clientMessages(CLIENT_NAMESPACES.panel)}>
      <SignOut />
      <PanelProviders>{children}</PanelProviders>
    </NextIntlClientProvider>
  );
}
