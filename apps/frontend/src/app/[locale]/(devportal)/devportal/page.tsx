import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

// Metadata is copy too, so it is translated like the rest. A page with an English <title> in a German tab is only half localised.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("devportal");
  return { title: t("title"), description: t("description") };
}

// Developer portal, per ADR-0400: the internal projection of the OpenAPI spec of every service, as one file behind the
// session gate of the `(devportal)` group. A reader opens it in a viewer of their own.
export default async function DevPortal() {
  const t = await getTranslations("devportal");
  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="mt-2">{t("description")}</p>
      <a
        href="/devportal/openapi/internal.json"
        download
        className="mt-4 inline-block text-primary hover:underline"
      >
        {t("download")}
      </a>
    </main>
  );
}
