// Devportal route-group layout, per ADR-0400. It sends the browser only the catalogue that these pages' client code reads.
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { SignOut } from "@/components/auth/sign-out";
import { clientMessages } from "@/i18n/client-messages";
import { CLIENT_NAMESPACES } from "@/i18n/client-namespaces";

export default async function DevportalLayout({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider messages={await clientMessages(CLIENT_NAMESPACES.devportal)}>
      <SignOut />
      {children}
    </NextIntlClientProvider>
  );
}
