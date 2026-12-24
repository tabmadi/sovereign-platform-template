import type { Metadata } from "next";
import { headers } from "next/headers";
import Script from "next/script";
import { getTranslations } from "next-intl/server";
import { createElement } from "react";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("apiReference");
  return { title: t("title"), description: t("description") };
}

// The public API reference, per ADR-0303: RapiDoc renders the anonymous public contract, read-only. Its module script
// carries the nonce of the request, so the strict CSP of ADR-0400 admits it.
export default async function ApiReference() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <>
      {createElement("rapi-doc", {
        "spec-url": "/docs/api/openapi.json",
        "render-style": "read",
        "show-header": "false",
        "allow-try": "false",
        "allow-search": "false",
        "allow-advanced-search": "false",
        "allow-authentication": "false",
        "allow-server-selection": "false",
      })}
      <Script type="module" src="/docs/api/rapidoc.js" nonce={nonce} strategy="afterInteractive" />
    </>
  );
}
