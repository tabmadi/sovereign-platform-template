import type { Metadata } from "next";
import { headers } from "next/headers";
import Script from "next/script";
import { getTranslations } from "next-intl/server";
import { createElement } from "react";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("apiReference");
  return { title: t("title"), description: t("description") };
}

// The public API reference, per ADR-0303: Redoc renders the anonymous public contract. Its script carries the nonce
// of the request, so the strict CSP of ADR-0400 admits it. Search needs a worker from a blob, which the CSP refuses,
// so search is off.
export default async function ApiReference() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <>
      {createElement("redoc", { "spec-url": "/docs/api/openapi.json", "disable-search": "" })}
      <Script src="/docs/api/redoc.js" nonce={nonce} strategy="afterInteractive" />
    </>
  );
}
